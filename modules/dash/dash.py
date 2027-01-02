#!/usr/bin/env python3
"""hive-dash: a view of the Hive: agents, comms, the mesh between them, work underway, and the control center. What it may do depends on the
route, see "who may do what" below. With no ~/.hive/web.json it is read-only but for the person's switches: pausing a login,
its stop lines, a thread's tier, and killing a running agent. With one (an installed Hive) it's also the chat and the settings.

Reads only: ~/run/*.json, ~/sessions/*.jsonl (tails), ~/log.jsonl, ~/board.jsonl, ~/kb/priorities.md,
~/.hive/{starter,usage,usage_5h,paused,login_limits}.json, ~/projects/*. Writes only ~/.hive/paused.json (POST /api/login-pause),
~/.hive/login_limits.json (POST /api/login-limit), ~/.hive/login_order.json (POST /api/login-order) and the "Set from the dashboard"
section of ~/kb/priorities.md (POST /api/tier). POST /api/kill is the only thing that signals: it kills one agent's run, writes ~/.hive/killed/<name>.json for
the starter, and appends a line each to ~/log.jsonl and ~/board.jsonl.
The web page is web/ next to this file; it does all its own counting in the browser.

  hive-dash                 text snapshot
  hive-dash --watch [S]     redraw every S seconds (default 5)
  hive-dash serve [--port P] web UI on http://127.0.0.1:P/ (loopback only; default 8077)
  hive-dash --json          the snapshot as JSON
"""
import base64, bisect, concurrent.futures, inspect, math, ipaddress, socket, urllib.parse, email.utils, shlex, errno, fcntl, gzip, hashlib, hmac, importlib.util, json, mmap, os, pty, pwd, re, secrets, select, shutil, signal, sqlite3, unicodedata, stat, struct, subprocess, sys, tempfile, termios, threading, time, zlib, contextlib
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

HOME = Path(os.environ.get("HIVE_HOME", Path.home()))
RUN, LOG, BOARD = HOME / "run", HOME / "log.jsonl", HOME / "board.jsonl"
HOME_FILES = HOME / "files"
STATE, PROJECTS = HOME / ".hive", HOME / "projects"
PRIORITIES = HOME / "kb" / "priorities.md"
UI_DIR = Path(__file__).resolve().parent / "web"  # the rebuilt page: index.html, css/, js/, vendor/ (local copies of the libraries the chat draws with). Only those are served, not its preview or fixtures.
DISPLAY_PAGES = ("/single-screen", "/dual-screen", "/dual-screen/1", "/dual-screen/2")  # TV pages: web/display.html; which tiles each shows is in js/display/layouts.js
UI_CT = {".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2",
         ".webmanifest": "application/manifest+json; charset=utf-8", ".png": "image/png", ".ico": "image/x-icon"}
APP_FILES = re.compile(r"(?:/new)?/(manifest\.webmanifest|call\.webmanifest|sw\.js|favicon\.ico|icons/[a-z0-9-]+\.(?:png|ico)|piano/(?:piano\.webmanifest|icon-[0-9]+\.png))")  # what lets a browser install the page as an app; plain files, served with no sign-in because the browser fetches them before it has one
THREAD_HOURS = 12


_VISIT = [0.0]
def is_visit(path, display, mode, test=False):
    """The person opening the app: not the sign-in page, a wall display, a read-only guest (who must change nothing), or a test."""
    return not display and not test and path not in ("/login", MCP_OAUTH_PATH) and mode != "view"


def note_visit(now=None):
    """Remember when a page was last opened: one timestamp in STATE/last-visit, written at most once a minute. The away line
    reads it (away-from); the check-in sender, once it ships, is to read one yes/no (`visited`). The time never leaves the machine."""
    now = time.time() if now is None else now
    if now - _VISIT[0] < 60: return
    _VISIT[0] = now
    try:
        STATE.mkdir(parents=True, exist_ok=True)
        try: prev = float((STATE / "last-visit").read_text())
        except (OSError, ValueError): prev = None
        if prev is not None and now - prev >= 1800: (STATE / "away-from").write_text(f"{prev:.0f}\n")   # a new visit after a gap: remember where the gap began, for the banner
        (STATE / "last-visit").write_text(f"{now:.0f}\n")
    except OSError: pass

def away_now(now=None):
    """/api/away-banner: {"days", "jobs", "ok"} when this visit follows 3+ quiet days and agents worked on the person's jobs meanwhile, else {}.
    Counts only. The gap is `away-from` (written by note_visit), honoured for 12 hours after that visit."""
    now = time.time() if now is None else now
    f = STATE / "away-from"
    try: since = float(f.read_text()); fresh = now - f.stat().st_mtime < 12 * 3600
    except (OSError, ValueError): return {}
    days = int((now - since) // 86400)
    if not fresh or days < 3: return {}
    # a job is one of the person's own conversations (person_threads). It counts once, by the last run on it that ended meanwhile. It isn't finished while an
    # agent is still on it, nor when that run was cut to go on later (a new message, a usage limit) or stopped by the person. It went fine if that run finished
    run, last = {}, {}   # pid -> thread of a run that hasn't ended; thread -> (by, exit) of the last run on it that ended since
    try:
        with open(LOG, "rb") as fh:
            for line in fh:
                st = b'"event": "start"' in line or b'"event":"start"' in line
                if not st and b'"event": "end"' not in line and b'"event":"end"' not in line: continue
                try: e = json.loads(line)
                except ValueError: continue
                if not isinstance(e, dict): continue
                if st: run[e.get("pid")] = e.get("thread"); continue
                th = run.pop(e.get("pid"), None)
                try: at = datetime.fromisoformat(e["at"]).timestamp()
                except (ValueError, KeyError, TypeError): continue
                if th and at > since: last[str(th)] = e.get("by"), e.get("exit")
    except OSError: pass
    going = {str(t) for t in run.values()}
    last = {t: v for t, v in last.items() if t not in going and v[0] not in ("woken", "moved", "reaped", "limit", "line_stopped", "pause_stopped", "person_killed")}
    if last: mine = person_threads(); last = {t: v for t, v in last.items() if t in mine}
    # `by` is why it ended ("finished", "login_rejected", "other"). Without one: an older log, where no exit code is a run the starter lost track of, not a failure
    return {"days": days, "jobs": len(last), "ok": sum(by == "finished" or not by and x in (0, None) for by, x in last.values())} if last else {}

def jload(p, d=None):
    try: return json.loads(Path(p).read_text())
    except Exception: return d


def jlines(p, tail_bytes=None, having=None):   # having: only the lines (bytes) it says yes to are parsed
    try:
        with open(p, "rb") as f:
            if tail_bytes:
                f.seek(0, 2); n = f.tell(); f.seek(max(0, n - tail_bytes))
                if n > tail_bytes: f.readline()  # drop partial line
            out = []
            for ln in f:   # line by line: reading the whole board first held it twice over
                if having and not having(ln): continue
                try: out.append(json.loads(ln))
                except Exception: pass
    except OSError:
        return []
    return out


def ts(s):
    try: return datetime.fromisoformat(str(s).replace("Z", "+00:00")).timestamp()
    except Exception: return None


def ago(t):
    if t is None: return "?"
    d = int(time.time() - t)
    if d < 0: return "now"
    if d < 90: return f"{d}s"
    if d < 5400: return f"{d // 60}m"
    if d < 172800: return f"{d / 3600:.1f}h"
    return f"{d // 86400}d"


def short(s, n):
    s = " ".join(str(s or "").split())
    return s if len(s) <= n else s[: n - 1] + "…"


def alive(pid):
    return bool(pid) and Path(f"/proc/{pid}").exists()


_effort = {}
def run_effort(pid):
    """The effort a running agent works at: CLAUDE_EFFORT in its environment if the starter set one, else the value
    Claude Code exports to its tool shells (seen while a tool runs; kept per pid). None until one is seen."""
    try: pid = int(pid)
    except (TypeError, ValueError): return None
    for k in [k for k in _effort if not alive(k)]: del _effort[k]
    if pid in _effort: return _effort[pid]
    def env_of(p):
        try: return next((v[14:].decode(errors="replace") for v in Path(f"/proc/{p}/environ").read_bytes().split(b"\0")
                          if v.startswith(b"CLAUDE_EFFORT=")), None)
        except OSError: return None
    kids = []
    try:
        for t in Path(f"/proc/{pid}/task").iterdir(): kids += (t / "children").read_text().split()
    except OSError: pass
    v = env_of(pid) or next((e for k in kids if (e := env_of(k))), None)
    if v: _effort[pid] = v
    return v


def bg_shells(pid):
    """How many background shells a run is parked on. Their stdout is a task file (the starter's release_shells uses the same test), and what
    they start inherits it, so only the topmost counts. The heavy queue can't see these, so without this a run waiting on one looks stuck."""
    return len(bg_shell_pids(pid))


def bg_shell_pids(pid):
    """The topmost background shells under a run (bg_shells' walk), as pids."""
    got, todo = [], []
    def kids(p):
        try:
            for t in Path(f"/proc/{p}/task").iterdir(): todo.extend((t / "children").read_text().split())
        except OSError: pass
    kids(pid)
    while todo:
        q = todo.pop()
        try: shell = "/tasks/" in os.readlink(f"/proc/{q}/fd/1")
        except OSError: shell = False
        if shell: got.append(q)
        else: kids(q)
    return got


def tail_line(path, n=4096):
    """The newest line a job wrote to its output file: the last non-empty line of the file's tail, after its last carriage return
    (a progress bar redraws in place), terminal codes taken out, secrets hidden, cut to 160 characters. None if it wrote nothing yet."""
    try:
        with open(path, "rb") as f:
            f.seek(0, 2); size = f.tell(); f.seek(max(0, size - n)); b = f.read(n)
    except OSError: return None
    for ln in reversed(b.decode(errors="replace").split("\n")):
        for part in reversed(ln.split("\r")):
            t = " ".join(ANSI.sub("", part).replace("\x1b", "").split())
            if t: return short(redact(t), 160)
    return None


def job_out(pid):
    """(path, mtime) of the regular file a job writes to: its stdout, else its stderr, the newer if both are files. None for a pipe or a terminal."""
    got = []
    for fd in (1, 2):
        try:
            p = os.readlink(f"/proc/{pid}/fd/{fd}"); st = os.stat(f"/proc/{pid}/fd/{fd}")
            if stat.S_ISREG(st.st_mode) and not p.endswith(" (deleted)"): got.append((p, st.st_mtime))
        except OSError: pass
    return max(got, key=lambda x: x[1]) if got else None


_btime = None
def proc_since(pid):
    """When a process started, in epoch seconds."""
    global _btime
    try:
        if _btime is None: _btime = next(int(l.split()[1]) for l in Path("/proc/stat").read_text().splitlines() if l.startswith("btime "))
        st = Path(f"/proc/{pid}/stat").read_text(); return _btime + int(st[st.rindex(")") + 2:].split()[19]) / TICK
    except (OSError, ValueError, IndexError, StopIteration): return None


def shell_cmd(pid):
    """What a background shell runs: the command inside Claude Code's wrapper (`... && eval '<cmd>' ...`, quotes as the shell reads them), else its command line."""
    c = proc_cmd(pid); s = c[-1] if c else ""; i = s.find("&& eval ")
    if i >= 0:
        try:
            lx = shlex.shlex(s[i + 8:], posix=True); lx.whitespace_split = True; w = lx.get_token()
            if w: return w
        except ValueError: pass
    return " ".join(c)


# ---------- where a job runs: which computer, its graphics card or its processor, and for which project (job_lines, Jobs, Subagents) ----------
def this_computer():
    """What this computer is called: its label in machines.json, else its own name, as on the Machine page."""
    n = MACHINE_USAGE.here(); return next((str(x.get("label") or n)[:60] for x in MACHINES.listed() if x["name"] == n), n)


def card_pids():
    """The processes on this computer's graphics card, as its driver lists them; none where there is no card. None when that can't be read
    (the driver doesn't answer, or the card is a make whose processes aren't read here): then a job isn't said to be on the processor either."""
    if not shutil.which("nvidia-smi"): return None if os.path.exists("/dev/kfd") else set()
    try: r = subprocess.run(["nvidia-smi", "--query-compute-apps=pid", "--format=csv,noheader"], capture_output=True, text=True, timeout=3)
    except (OSError, subprocess.SubprocessError): return None
    return None if r.returncode else {int(x) for x in r.stdout.split() if x.isdigit()}


def parent_pid(p):
    try: st = Path(f"/proc/{p}/stat").read_text(); return int(st[st.rindex(")") + 2:].split()[1])
    except (OSError, ValueError, IndexError): return 0


def upward(pids):
    """These processes and every process above them."""
    out = set()
    for p in pids:
        while p > 1 and p not in out: out.add(p); p = parent_pid(p)
    return out


def card_line():
    """The heavy processes waiting for the graphics card (their tickets, gq.<ns>.<pid>), as pids."""
    out = set()
    for q in (STATE / "heavy").glob("gq.*"):
        try: pid = int(q.name.rsplit(".", 1)[-1])
        except ValueError: continue
        if alive(pid) and any("heavy" in a for a in proc_cmd(pid)[:3]): out.add(pid)
    return out


class Chips:
    """Which jobs are on the graphics card, read once for a whole list. of(pid): "gpu" when it or something it started is on the card,
    "wait" when it waits in heavy's line for the card, else "cpu"; None when the card can't be read."""
    def __init__(self):
        self.on = card_c.get(); self.card, self.line = upward(self.on or ()), upward(card_line())

    def of(self, pid): return "gpu" if pid in self.card else "wait" if pid in self.line else None if self.on is None else "cpu"


PROJECT_SAID = re.compile(r"(?:^|[\s'\"`=:;,(<>&|])(?:(?:~|\$HOME|\$\{HOME\}|" + re.escape(str(HOME)) + r")/)?projects/(\w[\w.-]*)")

def folder_project(d):
    """The project a folder is in: projects/NAME. A git working copy, wherever it is and whatever it is called, is its project's: it says
    in its .git file which one it was made from. None for any other folder."""
    if "\0" in str(d): return None   # no folder has one in its name, and asking the disk about it is an error that would lose the caller's other rows
    d = Path(d); rel = d.relative_to(PROJECTS).parts if d.is_relative_to(PROJECTS) else ()
    for p in (d, *d.parents):
        if p in (HOME, PROJECTS) or os.path.isdir(p / ".git"): break
        m = re.match(r"gitdir: (.+)/\.git/worktrees/", plain_file(p / ".git"))
        if m and Path(m[1]).parent == PROJECTS: rel = (Path(m[1]).name,); break
    return rel[0] if rel and PROJ_NAME.fullmatch(rel[0]) and (PROJECTS / rel[0]).is_dir() else None


def project_of(pid, cmd=""):
    """Which project a job is for, as far as the job itself says. "project": the one its working folder is in. "named": else the one its command
    names, which can be only where its script is kept (one project's tool, run for another), so the page puts the project of the job's conversation
    before it (ui/helpers.js projectOf). None when it says none, or when the command names several: picking one would be a guess."""
    try: at = pid and folder_project(os.readlink(f"/proc/{pid}/cwd"))
    except OSError: at = None
    said = set() if at else {folder_project(PROJECTS / n) for n in PROJECT_SAID.findall(cmd)} - {None}
    return {"project": at or None, "named": said.pop() if len(said) == 1 else None}


def far_read():
    """The other computers and their jobs (machines.py view), for far_lines. [] when none of them takes jobs, so nothing is asked over the network."""
    if not any(x.get("queue") for x in MACHINES.listed()): return []
    try: return MACHINES.view(MACHINE_USAGE)["machines"]
    except Exception as e: print(f"dash: the other computers' jobs: {type(e).__name__}: {str(e)[:160]}", file=sys.stderr, flush=True); return []


def far_lines():
    """job_lines' rows for the jobs other computers take from a queue (machines.json "queue"), running and waiting, that say whose they are (the
    job file's "by"); one that doesn't is on the Machine page only. "waits": it hasn't started. "off": that computer is off, so nothing moves.
    A job file can name a conversation the board doesn't have (a post's id, once): then "thread" is None, and the page puts the job in its agent's own."""
    rows = [{"agent": r["by"], "thread": r.get("thread"), "kind": m["name"], "cmd": r["id"], "what": r.get("what") or r["id"], "since": r.get("since"), "line": None, "at": None,
             "machine": m["label"], "chip": r.get("chip"), "project": r.get("project"), "named": None, "waits": k == "queued", "off": m["state"] == "down"}
            for m in far_c.get() for k in ("running", "queued") for r in (m.get("jobs") or {}).get(k) or [] if r.get("by")]
    if rows: INDEX.refresh()
    return [{**r, "thread": r["thread"] if r["thread"] in INDEX.threads else None} for r in rows]


HEAVY_WAITS = re.compile(r"heavy: (?:.*, )?waiting\b")  # what heavy writes in a job's output while the job stands in line


def job_lines(runs=None):
    """HA-24: each job an agent started that is running now, with the newest line it wrote, for the head of its conversation.
    Two kinds: a run's background shells (their stdout is the task file) and heavy's lanes, the graphics card's too (the lane's .pid file
    names the heavy process, whose stdout the job inherits). One job seen both ways is one row, the lane's. A job writing to a pipe has no line: line None.
    "what" is what the agent said the job is for when it started it (run_whats), None where it said nothing.
    machine, chip, project and named say where it runs (this_computer, Chips, project_of); the last three are None when nothing here can tell.
    An agent's jobs on another computer come after them (far_lines).
    [{"agent", "thread", "kind": "shell"|lane name, "cmd", "what", "since", "line", "at": when its file last changed, "machine", "chip", "project", "named"}]."""
    d, out, runs = STATE / "heavy", {}, runs if runs is not None else [jload(f, {}) or {} for f in sorted(RUN.glob("*.json"))]
    thread_of, shell_key, here, chips = {}, {}, this_computer(), Chips()
    def lane_since(lane, pid):
        try: return (d / f"{lane}.who").stat().st_mtime
        except OSError: return proc_since(pid)
    for r in runs:
        if not alive(r.get("pid")): continue
        name = r.get("name"); thread_of.setdefault(name, r.get("thread")); whats = None
        for q in bg_shell_pids(r.get("pid")):
            o = job_out(q); shell_key[int(q)] = k = o[0] if o else f"pid:{q}"
            cmd = shell_cmd(q); whats = run_whats(r.get("out")) if whats is None else whats
            out[k] = {"agent": name, "thread": r.get("thread"), "kind": "shell", "cmd": short(redact(cmd), 200), "what": whats.get(cmd.strip()), "since": proc_since(q),
                       "line": tail_line(o[0]) if o else None, "at": o[1] if o else None, "machine": here, "chip": chips.of(int(q)), **project_of(q, cmd)}
    for pf in sorted(d.glob("*.pid")):
        lane = pf.stem
        if not re.fullmatch(r"slot\d+|quick\d+|first|gpu", lane): continue
        try: pid = int(pf.read_text().split()[0]); who = (d / f"{lane}.who").read_text().split(None, 2)
        except (OSError, ValueError, IndexError): continue
        if not alive(pid) or not any("heavy" in a for a in proc_cmd(pid)[:3]): continue
        o, up = job_out(pid), pid
        for _ in range(12):  # a heavy job started inside a background shell is that shell's row, told by its lane
            up = parent_pid(up)
            if up <= 1 or up in shell_key: break
        k = shell_key.get(up) or (o[0] if o else f"pid:{pid}"); was = out.pop(k, None) or {}
        if not o and was.get("line"): o = (k, was.get("at"))
        name = who[0] if who and who[0] not in ("?", "") else (was.get("agent") or "?")
        line, own = tail_line(o[0]) if o else None, project_of(pid, " ".join(proc_cmd(pid)))
        if HEAVY_WAITS.match(line or ""): line = None  # it has its lane by now and has written nothing since: heavy's word from the queue no longer holds
        out[k] = {"agent": name, "thread": was.get("thread") or thread_of.get(name), "kind": lane, "cmd": short(redact(who[2] if len(who) > 2 else ""), 200), "what": was.get("what"),
                  "since": min([x for x in (was.get("since"), lane_since(lane, pid)) if x] or [None]),
                  "line": line, "at": o[1] if o else None,
                  "machine": here, "chip": "gpu" if lane == "gpu" else chips.of(pid), **{k: own[k] or was.get(k) for k in own}}
    return sorted(out.values(), key=lambda j: j["since"] or 0) + far_lines()


def describe_tool(name, inp):
    """What a tool call is doing, in plain words where the call gives us any."""
    inp = inp or {}
    fn = Path(str(inp.get("file_path") or "")).name
    if name == "Bash": return inp.get("description") or f"Running: {inp.get('command', '')}"
    if name in ("Agent", "Task"): return f"Delegating: {inp.get('description') or inp.get('prompt', '')}"
    if name == "Skill" and inp.get("skill"): return f"Using the {inp['skill']} skill"
    if name in ("Read", "Edit", "Write") and fn:
        return {"Read": "Reading ", "Edit": "Editing ", "Write": "Writing "}[name] + fn
    for k in ("description", "pattern", "query", "url", "skill"):
        if inp.get(k): return f"{name}: {inp[k]}"
    return name


_activity = {}  # out path -> (mtime, result): a session's tail is parsed again only once it has changed

_POST_CMD = re.compile(r"\b(?:hive|hive)\s+post\b([^\n]*?)<<-?\s*(['\"]?)(\w+)\2[^\n]*\n", re.S)


def partial_str(raw, key="command"):
    """The value of KEY in a JSON object cut off part way (a streamed tool input), decoded as far as it goes."""
    m = re.search(r'"%s"\s*:\s*"' % re.escape(key), raw or "")
    if not m: return None
    s, i, out, q, b = raw[m.end():], 0, [], -1, -1
    while i < len(s):
        if q < i: q = (s.find('"', i) + 1 or len(s) + 1) - 1   # the next quote and the next backslash: what lies before both is taken in one
        if b < i: b = (s.find("\\", i) + 1 or len(s) + 1) - 1   # piece, as a long answer is decoded again at every read
        if i < min(q, b): out.append(s[i:min(q, b)]); i = min(q, b); continue
        if i == q: break
        if i == b:
            esc = s[i:i + 6] if s[i + 1:i + 2] == "u" else s[i:i + 2]
            if len(esc) < (6 if s[i + 1:i + 2] == "u" else 2): break   # an escape cut in half: stop before it
            try: out.append(json.loads('"' + esc + '"'))
            except ValueError: pass
            i += len(esc)
    return "".join(out)


def post_draft(cmd):
    """(text, thread flag) of an `hive post ... <<'X'` command still being written, or None. Text stops at the closing X line."""
    m = _POST_CMD.search(cmd or "")
    if not m: return None
    body = cmd[m.end():]
    end = re.search(r"(?m)^%s\s*$" % re.escape(m.group(3)), body)
    if end: body = body[:end.start()]
    else:   # a last line that may yet be the closing word: hold it back so the text only grows
        last = body.rsplit("\n", 1)[-1]
        if last and m.group(3).startswith(last.strip()): body = body[:len(body) - len(last)]
    th = re.search(r"--thread[= ]\s*['\"]?([\w.-]+)", m.group(1))
    return body.rstrip("\n"), th.group(1) if th else None


_steps = {}  # out path -> [bytes read, tool calls so far, mid-line]: a run's step count, read on from where it stopped (a long run's log is many MB)
_steps_lock = threading.Lock()   # live() runs on more than one request thread at once
_STEP = re.compile(rb'"type"\s*:\s*"tool_use"')
_SUB = re.compile(rb'"parent_tool_use_id"\s*:\s*"')   # a helper's (subagent's) line: its calls are the helper's, shown under it
_whats = {}  # out path -> {a Bash command: what the run said it is for}, filled by the same read as _steps
_summing = {}  # out path -> (when it began, its newest notice): a run writing the summary it carries on from (note_summing), by the same read
_STATUS = (b'{"type":"system","subtype":"status"', b'{"type": "system", "subtype": "status"')
SUM_QUIET = 300   # its log says so every 30 s, 191 s apart at most in 4,693 of them: none for this long, and the run is no longer at it
STEP_READ = 4 << 20   # bytes read per poll at most, so a run first seen with a long log doesn't hold the poll


def run_steps(out):
    """How many tool calls (steps) a run has made so far, from its whole stream-json output (the step count beside its run time in a
    conversation, post 120201188aec). Only whole assistant lines of the run itself count: a streamed call's content_block_start is
    the same call again, and a helper's calls belong to the helper."""
    p = str(out or "")
    try: n = os.path.getsize(p)
    except OSError: return None
    with _steps_lock:
        at, k, mid = _steps.get(p) or [0, 0, False]
        if n < at: at, k, mid = 0, 0, False; _whats.pop(p, None); _summing.pop(p, None)   # a new file under the same name
        if n > at:
            try:
                with open(p, "rb") as f:
                    f.seek(at); data = f.read(min(n - at, STEP_READ))
            except OSError: return k
            end = data.rfind(b"\n") + 1   # a line still being written is read next time
            if not end and len(data) == STEP_READ: at += len(data); mid = True   # one line longer than a read: pass over it
            else:
                lines = data[:end].split(b"\n")
                if mid and lines: lines = lines[1:]; mid = False   # the tail of a line passed over
                for line in lines:
                    if line.startswith(_STATUS): note_summing(p, line); continue
                    if b'"Bash"' in line and b'"description"' in line and line.startswith((b'{"type":"assistant"', b'{"type": "assistant"')): note_whats(p, line)
                    if (line.startswith(b'{"type":"assistant"') or line.startswith(b'{"type": "assistant"')) and not _SUB.search(line):
                        k += len(_STEP.findall(line))
                at += end
        _steps[p] = [at, k, mid]
        return k


def note_whats(p, line):
    """Keep what each Bash call of a stream-json line says it is for, by its command (run_whats)."""
    try: body = json.loads(line)["message"]["content"]
    except (ValueError, KeyError, TypeError): return
    for c in body if isinstance(body, list) else []:
        inp = c.get("input") if isinstance(c, dict) and c.get("name") == "Bash" else None
        if isinstance(inp, dict) and isinstance(inp.get("command"), str) and isinstance(inp.get("description"), str) and inp["description"].strip():
            _whats.setdefault(p, {})[inp["command"].strip()] = short(redact(" ".join(inp["description"].split())), 160)


def run_whats(out):
    """{command: what it is for} of a run's Bash calls so far, helpers' too. A background shell's own command line finds its words here:
    its last line of output told the person nothing ("pressed This chat")."""
    if run_steps(out) is None: return {}
    with _steps_lock: return dict(_whats.get(str(out or "")) or {})


def note_summing(p, line):
    """Follow a run's notices that it is writing itself a summary (Claude Code's compaction): "compacting" every 30 s, then one with its result."""
    try: d = json.loads(line)
    except ValueError: return
    if d.get("compact_result"): _summing.pop(p, None)
    elif d.get("status") == "compacting" and (t := ts(d.get("written_at"))):
        first, newest = _summing.get(p) or (t, t)
        _summing[p] = (first if t - newest < SUM_QUIET else t, t)   # one that never got its end (the run was killed in it) is not where this one began


def summing(out):
    """When a run began the summary it is writing itself now, or None. Meanwhile it takes no step and reads nothing sent to it, for a
    minute or two and up to nine, and its last step stood there as what it was doing (hive-meta, the 12-18..12-25 waits)."""
    if run_steps(out) is None: return None
    with _steps_lock: first, newest = _summing.get(str(out or "")) or (None, 0)
    return first if time.time() - newest < SUM_QUIET else None


DRAFT_MAX = 100000   # characters of a draft: past it the first ones go, and the page would redraw it all at every read
CALL_BACK = 4 * 1024 * 1024   # how far back the first read of a run's log looks for the start of the call it is writing
_calls = {}  # out path -> [bytes read, the Bash call being streamed or None], read on from where it stopped
_calls_lock = threading.Lock()


def open_call(p):
    """The Bash call the run is writing right now ({"i", "raw"}), or None. Streamed text takes about 27 bytes of log a character, so
    the last 256 KB no longer held the start of an answer past some 10,000 characters: it went off the screen while it was being
    written, and came back only as the finished message (J46)."""
    try: n = p.stat().st_size
    except OSError: return None
    with _calls_lock:
        at, cur = _calls.get(str(p)) or (None, None)
        first = at is None or n < at   # not read yet, or a new file under the same name
        if first: at, cur = max(0, n - CALL_BACK), None
        try:
            with open(p, "rb") as f: f.seek(at); data = f.read(n - at)
        except OSError: return cur
        end = data.rfind(b"\n") + 1   # a line still being written is read next time
        lines = data[:end].split(b"\n")
        if first and at and end: lines = lines[1:]   # the tail of a line
        for line in lines:
            try: e = json.loads(line)
            except ValueError: continue
            t = e.get("type") if isinstance(e, dict) else None
            if t in ("user", "result"): cur = None   # the tool ran: the post is on the board now
            if t != "stream_event": continue
            ev = e.get("event") or {}; et = ev.get("type")
            if et == "content_block_start":
                b = ev.get("content_block") or {}
                if b.get("type") == "tool_use" and b.get("name") == "Bash": cur = {"i": ev.get("index"), "raw": []}
            elif et == "content_block_delta" and cur and ev.get("index") == cur["i"]:
                d = ev.get("delta") or {}
                if d.get("type") == "input_json_delta": cur["raw"].append(d.get("partial_json") or "")
            elif et == "message_start" and cur and not cur.get("done"): cur = None
            elif et == "content_block_stop" and cur and ev.get("index") == cur["i"]: cur["done"] = True
        _calls[str(p)] = [at + end, cur]
        return {**cur, "raw": list(cur["raw"])} if cur else None


def activity(out):
    """Last thing the session did, from the tail of its stream-json output."""
    p = Path(out or "")
    res = {"last": None, "doing": "", "said": "", "turns": 0, "cost": None, "draft": None}
    try: m = p.stat().st_mtime
    except OSError: return res
    hit = _activity.get(str(p))
    if hit and hit[0] == m: return hit[1]
    res["last"] = m
    last = None  # the call "doing" names: once it fails (a Stop and send cuts it) it is not what the session is doing
    for e in jlines(p, 256 * 1024):
        t = e.get("type")
        if t == "user":
            body = (e.get("message") or {}).get("content")
            if isinstance(body, list) and any(isinstance(c, dict) and c.get("type") == "tool_result" and c.get("is_error") and c.get("tool_use_id") == last for c in body) and last: res["doing"] = ""
        if t == "assistant":
            for c in e.get("message", {}).get("content", []) or []:
                if c.get("type") == "tool_use":
                    last = c.get("id")
                    res["doing"] = describe_tool(c.get("name"), c.get("input"))
                elif c.get("type") == "text" and c.get("text", "").strip():
                    res["said"] = c["text"]
        elif t == "result":
            res["turns"] += 1
            if e.get("total_cost_usd") is not None: res["cost"] = e["total_cost_usd"]
    cur = open_call(p)   # E11: a post it writes shows as a draft until it runs
    if cur:
        d = post_draft(partial_str("".join(cur["raw"])))
        if d and d[0].strip(): res["draft"] = {"text": d[0][-DRAFT_MAX:], "thread": d[1], "at": m}
    res["said"] = short(redact(res["said"]), 600); res["doing"] = short(redact(res["doing"]), 300)   # hidden first, then cut: a key cut in two no longer looks like one
    _activity[str(p)] = (m, res)
    return res


def board():
    """The board's posts one at a time. Parsed all at once they are about 500 MB, and two page requests together took the dash past its limit."""
    try:
        with open(BOARD, "rb") as f:
            for ln in f:
                try: p = json.loads(ln)
                except Exception: continue
                if isinstance(p, dict): yield p
    except OSError:
        return


def sign_in_ends(p):
    """Epoch seconds when this login's sign-in ends for good (core/login_end.py), None when its credentials give no date."""
    if str(HOME / "core") not in sys.path: sys.path.insert(0, str(HOME / "core"))
    try:
        import login_end
        return login_end.ends_at(p)
    except Exception: return None


def logins():
    """[{name, path, weekly}] for each login in the config, with the starter's last usage reading."""
    c = jload(HOME / "core" / "config.json", {}) or {}
    names = {str(Path(k).expanduser()): v for k, v in (c.get("login_names") or {}).items()}
    used = jload(STATE / "usage.json", {}) or {}
    five = jload(STATE / "usage_5h.json", {}) or {}
    resets = jload(STATE / "usage_resets.json", {}) or {}
    off, lines = paused_logins(), login_limits()
    scoped = jload(STATE / "usage_scoped.json", {}) or {}
    held = (jload(STATE / "starter.json", {}) or {}).get("limits") or {}
    out = []
    for l in c.get("logins") or []:
        p = str(Path(l).expanduser())
        mine = lines.get(p) if isinstance(lines.get(p), dict) else {}
        lv, at = LIVE.get(p), used.get("_checked")
        if lv and lv["at"] > (at or 0):  # the dashboard's own reading (every 30 s at best) is newer than the starter's (every 5 min)
            used, five, resets, at = {**used, p: lv["weekly"]}, {**five, p: lv["five"]}, {**resets, p: lv["resets"]}, lv["at"]
            if lv.get("scoped") is not None: scoped = {**scoped, p: lv["scoped"]}
        out.append({"name": names.get(p) or Path(p).name.removeprefix(".claude-").lstrip("."), "path": p, "weekly": used.get(p),
                    "five": five.get(p) if isinstance(five, dict) else None, "paused": p in off, "read_at": at, "gap": USAGE_GAP.get(p), "read_error": USAGE_ERR.get(p),
                    "resets": (resets.get(p) if isinstance(resets, dict) else None) or {}, "plan": plan_of(p), "ends": sign_in_ends(p),
                    # no 5-hour limit on this plan: the usage API's five_hour is null on a successful read (cc0 shows 0.0)
                    "no_five_hour": isinstance(resets, dict) and p in resets and (resets[p].get("has_five_hour") is False
                                    or ("has_five_hour" not in resets[p] and isinstance(five, dict) and five.get(p) is None)),
                    # a model's own weekly share inside the weekly limit (Fable's), and the models the starter holds on it now
                    "scoped": scoped.get(p) if isinstance(scoped.get(p), dict) else {},
                    "held_models": sorted(k.partition("#")[2] for k, v in held.items() if isinstance(k, str) and k.startswith(p + "#")
                                          and isinstance(v, (int, float)) and v > time.time()),
                    "stop": {"weekly": mine.get("weekly"), "five_hour": mine.get("five_hour"), "global": c.get("usage_stop_pct")}})
    return out


LIVE = {}  # {login path: {"at", "weekly", "five", "resets"}}: the dashboard's own usage readings, see live_usage()


def scoped_shares(r):
    """{family: {"percent", "resets"}} from a usage reply's limits[] rows of kind weekly_scoped (Fable's own weekly bar), as the starter reads them."""
    out = {}
    for row in (r or {}).get("limits") or []:
        if not isinstance(row, dict) or row.get("kind") != "weekly_scoped" or not isinstance(row.get("percent"), (int, float)): continue
        name = str((((row.get("scope") or {}).get("model") or {}).get("display_name")) or "").lower()
        fam = next((f for f in ("fable", "opus", "sonnet") if f in name), None)
        if not fam: continue
        try: at = datetime.fromisoformat(row["resets_at"]).timestamp() if row.get("resets_at") else None
        except (TypeError, ValueError): at = None
        out[fam] = {"percent": row["percent"], "resets": at}
    return out


USAGE_ERR = {}  # {login path: why the last read failed}
USAGE_GAP = {}  # {login path: seconds between reads}: live_usage()'s pace per login, shown on /api/usage


def live_usage(base=30, most=900):
    """Read the usage API for each login not paused, as often as the API allows (every `base` seconds at best), so the Usage page
    is live. Same call as the starter's usage(); the token is only sent to api.anthropic.com. On a 429 that login's gap
    doubles (or takes Retry-After, up to `most`); each good read after that takes 10% off again, so it settles at the
    fastest pace the API takes. Other errors (expired token, network) keep the last reading. Runs in its own thread."""
    import urllib.request, urllib.error
    due = {}  # {login path: next read time}
    while True:
        c = jload(HOME / "core" / "config.json", {}) or {}
        off = paused_logins()
        if holder_hive(): time.sleep(base); continue  # a demo Hive: no sign-in to read with; the starter reads the holder
        for l in c.get("logins") or []:
            p = str(Path(l).expanduser())
            if p in off or due.get(p, 0) > time.time(): continue
            gap = USAGE_GAP.get(p, base)
            try:
                tok = json.loads((Path(p) / ".credentials.json").read_text())["claudeAiOauth"]["accessToken"]
                req = urllib.request.Request("https://api.anthropic.com/api/oauth/usage", headers={
                    "Authorization": f"Bearer {tok}", "anthropic-beta": "oauth-2025-04-20"})
                r = json.load(urllib.request.urlopen(req, timeout=15))
                ep = lambda w: datetime.fromisoformat(w["resets_at"]).timestamp() if w and w.get("resets_at") else None
                w, f = r.get("seven_day") or {}, r.get("five_hour")
                LIVE[p] = {"at": time.time(), "weekly": w.get("utilization"), "five": (f or {}).get("utilization"),
                           "resets": {"weekly": ep(w), "five_hour": ep(f), "has_five_hour": f is not None}, "scoped": scoped_shares(r)}
                gap = max(base, gap * 0.9); USAGE_ERR.pop(p, None)
            except urllib.error.HTTPError as e:
                if e.code == 429:
                    try: ra = float(e.headers.get("Retry-After") or 0)
                    except ValueError: ra = 0
                    gap = min(most, max(gap * 2, ra))
                else: gap = max(gap, 60)
                USAGE_ERR[p] = f"HTTP {e.code}"
            except Exception as e: gap, USAGE_ERR[p] = max(gap, 60), type(e).__name__
            USAGE_GAP[p], due[p] = gap, time.time() + gap
        time.sleep(1)


USAGE_HISTORY = STATE / "usage_history.jsonl"  # one line every 10 minutes: each login's weekly and 5-hour use, for the Usage page's history


def week_now(l, t=None):
    """A login's weekly use in percent as of now: 0 once its weekly reset has passed with no newer reading. None if never read."""
    w, r = l.get("weekly"), (l.get("resets") or {}).get("weekly")
    if w is None: return None
    return 0.0 if r and r < (t or time.time()) else w


def record_usage(every=600):
    """Append each login's use to USAGE_HISTORY every `every` seconds, so the history holds for logins no session has
    used lately (the session logs only report the login they ran on). Runs in its own thread; a failed write skips that tick."""
    while True:
        t = time.time()
        try:
            row = {}
            for l in logins():
                w = week_now(l, t)
                if w is None: continue
                r5 = (l.get("resets") or {}).get("five_hour")
                row[l["path"]] = {"w": w, "f": 0.0 if r5 and r5 < t else l.get("five")}
            if row:
                with open(USAGE_HISTORY, "a") as fh: fh.write(json.dumps({"t": round(t), "l": row}) + "\n")
        except (OSError, ValueError): pass
        time.sleep(every)


_hist = {"key": None, "rows": []}


def usage_history():
    """USAGE_HISTORY's rows, re-read only when the file changes."""
    try: st = USAGE_HISTORY.stat(); key = (st.st_mtime, st.st_size)
    except OSError: return []
    if _hist["key"] != key: _hist.update(key=key, rows=jlines(USAGE_HISTORY))
    return _hist["rows"]


def holder_hive():
    """True on a demo Hive (projects/demo-hives): its Claude calls go through the owner's login holder, so it has no sign-in
    of its own and the usage API can't be asked; the starter's usage.json carries the holder's "% of the allowance used"."""
    try:
        c = str(HOME / "core")
        if c not in sys.path: sys.path.insert(0, c)  # called every live_usage pass: add it once
        import sandbox
        return bool(sandbox.holder())
    except Exception: return False


DEMO_SETS = (("hardware", ("pcb-flow", "chip-flow", "mech", "fw")), ("research", ("autoresearch", "lit", "inquiry", "research")))
def demo_set():
    """A demo Hive's module set, from the modules it has: "hardware", "research" or "plain". Picks the example first messages a guest sees."""
    for name, mods in DEMO_SETS:
        if any((HOME / "modules" / m).is_dir() for m in mods): return name
    return "plain"


def plan_of(p):
    """A login's plan as a short label ("Pro", "Max 20x"), from the non-secret fields of its credentials file; None if unknown.
    Reads only subscriptionType and rateLimitTier, never the tokens."""
    if holder_hive(): return "Demo allowance"
    try: o = json.loads((Path(p) / ".credentials.json").read_text())["claudeAiOauth"]
    except (OSError, ValueError, KeyError, TypeError): return None
    sub, tier = str(o.get("subscriptionType") or ""), str(o.get("rateLimitTier") or "")
    if not sub: return None
    m = re.search(r"_(\d+x)$", tier)
    if sub == "max" and m and m.group(1) == "20x": return "Ultra"  # the 20x Max plan is sold as Ultra now; the login still says max_20x
    return sub.capitalize() + (f" {m.group(1)}" if m and sub == "max" else "")


def login_limits():
    v = jload(STATE / "login_limits.json", {})
    return v if isinstance(v, dict) else {}


@contextlib.contextmanager
def logins_lock():
    """Around the read and the write of paused.json and login_limits.json. `hive login` and core/agentlogin.py take the same lock. ValueError after 10 seconds."""
    if str(HOME / "core") not in sys.path: sys.path.insert(0, str(HOME / "core"))
    try: from durable import Busy, locked
    except ImportError: yield; return   # a core from before 2026-12-26
    try:
        with locked(STATE / "logins.lock"): yield
    except Busy: raise ValueError("Something else is changing the accounts right now, so nothing was changed. Try again in a minute.")


def set_limits(name, d):
    """Set or clear the stop lines of the login called `name` (the starter's stop_lines reads them every poll).
    d: {"weekly": N|None, "five_hour": N|None}, only the keys given; numbers are clamped to 0-100. True if the login exists."""
    hit = [l["path"] for l in logins() if l["name"] == name]
    if not hit: return False
    with logins_lock():
        allv = login_limits(); mine = dict(allv.get(hit[0]) or {})
        for k in ("weekly", "five_hour"):
            if k not in d: continue
            if d[k] is None: mine.pop(k, None)
            else: mine[k] = min(100.0, max(0.0, float(d[k])))
        if mine: allv[hit[0]] = mine
        else: allv.pop(hit[0], None)
        t = STATE / f".login_limits.json.{os.getpid()}.{threading.get_ident()}"
        t.write_text(json.dumps(allv, indent=1)); t.replace(STATE / "login_limits.json")
    return True


def paused_logins():
    v = jload(STATE / "paused.json", [])
    return v if isinstance(v, list) else []


def set_paused(name, on):
    """Pause or resume the login called `name`: the only thing this program writes. The starter reads the file every poll.
    True if there's a login by that name."""
    hit = [l["path"] for l in logins() if l["name"] == name]
    if not hit: return False
    with logins_lock():
        v = [x for x in paused_logins() if x != hit[0]] + ([hit[0]] if on else [])
        t = STATE / f".paused.json.{os.getpid()}.{threading.get_ident()}"
        t.write_text(json.dumps(v, indent=1)); t.replace(STATE / "paused.json")
    try:  # every login paused at once is a hive pause (core/pauses.py), so checks over that window read inconclusive
        sys.path.insert(0, str(HOME / "core")); import pauses
        pauses.note({l["path"] for l in logins()} <= set(v), "dashboard " + ("pause" if on else "resume"), by="dash", path=STATE / "pauses.jsonl")
    except Exception: pass
    return True


def login_order(ls):
    """How the logins (`ls`, from logins()) are used, for the page: {"mode": "even" (all at once) | "order" (one used up, then the next),
    "order": every login's name}. ~/.hive/login_order.json, read the way the starter's login_order reads it: missing or malformed is "even", and with an order set a login
    it leaves out comes after the rest, least used first."""
    v = jload(STATE / "login_order.json", {}); v = v if isinstance(v, dict) else {}
    o = v.get("order"); o = o if isinstance(o, list) and all(isinstance(x, str) and x for x in o) else []
    at = {p: i for i, p in enumerate(dict.fromkeys(str(Path(os.path.expanduser(x))) for x in o))}
    on = v.get("mode") == "order" and bool(at)
    return {"mode": "order" if on else "even",
            "order": [l["name"] for l in sorted(ls, key=lambda l: (at.get(l["path"], len(at)), (l["weekly"] or 0) if on else 0))]}


def set_login_order(mode, names):
    """Save how the logins are used: `names` is the order, and a login it leaves out goes last. The starter reads the file each time it picks
    a login, so the paths are written as core/config.json has them. False, and nothing written, if a name isn't a login's."""
    said = {str(Path(l).expanduser()): l for l in (jload(HOME / "core" / "config.json", {}) or {}).get("logins") or []}
    by = {l["name"]: said[l["path"]] for l in logins()}
    if not all(n in by for n in names): return False
    v = {"mode": mode, "order": [by[n] for n in dict.fromkeys([*names, *by])], "at": now_iso()}
    t = STATE / f".login_order.json.{os.getpid()}.{threading.get_ident()}"
    t.write_text(json.dumps(v, indent=1)); t.replace(STATE / "login_order.json")
    return True


# ---------- progress: the scoreboard, the asks register, runs' outcomes and the improvements ledger (GET /api/progress) ----------
def last_per_id(path, limit=None):
    """An append-only ledger where the last record per id wins, as a dict in first-seen order."""
    out = {}
    try:
        for line in path.read_text(errors="replace").splitlines():
            try: r = json.loads(line)
            except ValueError: continue
            if isinstance(r, dict) and r.get("id"): out[r["id"]] = {**out.get(r["id"], {}), **r}
    except OSError: pass
    return out

# Each of these children reads the whole board: 200-480 MB apiece (58 MB board, 2026-11-30), charged to the dash's 2 GB cap. Unbounded,
# a cold start ran progress, focus, goals and asks together on top of the dash's own 300-500 MB and the unit was OOM-killed (3 in 5 min).
CORE_JSON_SLOTS = threading.BoundedSemaphore(2)
# These three read little (23 to 42 MB each, 2026-12-29) and a page waits on them, so they don't stand in line behind the big ones.
CORE_LIGHT, CORE_LIGHT_SLOTS = {"told.py", "front.py", "asklook.py"}, threading.BoundedSemaphore(3)
# progress.py takes minutes and 780 MB on a loaded machine (2026-12-30): a cgroup of its own, outside the dash's 2 GB, and then a slot of its own
PROGRESS_SCOPE = ["systemd-run", "--user", "--scope", "--quiet", "--collect", "-p", "MemoryMax=1500M"]
PROGRESS_SLOT, PROGRESS_SCOPED = threading.BoundedSemaphore(1), {}
# The other big ones get such a cgroup too, and keep to the two shared slots. Inside the dash's 2 GB, focus.py and goals.py (300 to 450 MB each, for 6 s after a
# quiet spell) pushed the dash's own memory out to the disk, and a board's first 3D picture took 7.6 and 9.2 s (2026-12-31, projects/engineering-views).
# --slice-inherit: a page waits on some of them, so they stay in the dash's slice, out of the one all agents and jobs share.
CORE_BIG, BIG_SCOPE = {"focus.py", "goals.py", "asks.py", "away.py"}, PROGRESS_SCOPE + ["--slice-inherit"]

def core_how(script):
    """(what goes before python, the slots) for one core script. Without a user systemd to scope them, progress.py and CORE_BIG run inside the dash's own cgroup, in the shared slots."""
    if script == "progress.py" or script in CORE_BIG:
        if "ok" not in PROGRESS_SCOPED:
            try: PROGRESS_SCOPED["ok"] = subprocess.run(BIG_SCOPE + ["true"], capture_output=True, timeout=20).returncode == 0
            except (OSError, subprocess.SubprocessError): PROGRESS_SCOPED["ok"] = False
        if PROGRESS_SCOPED["ok"]: return (BIG_SCOPE, CORE_JSON_SLOTS) if script in CORE_BIG else (PROGRESS_SCOPE, PROGRESS_SLOT)
    return [], CORE_LIGHT_SLOTS if script in CORE_LIGHT else CORE_JSON_SLOTS


def core_json(script, *args, timeout=90, within=None):
    """One core script's --json output, at low priority so the dash never slows an agent. None when it can't answer, and why goes to this service's log.
    At most two run at once, and three of CORE_LIGHT and a scoped progress.py beside them; the next waits its turn. That wait isn't counted against `timeout`.
    `within`: the seconds the wait and the script may take together."""
    f = HOME / "core" / script
    if not f.exists(): return None
    before, slots = core_how(script)
    t0 = time.time()
    if slots.acquire(timeout=within):
        try:
            left = timeout if within is None else max(1, min(timeout, within - (time.time() - t0)))
            r = subprocess.run(["nice", "-n", "15", *before, sys.executable, "-I", str(f), *args], capture_output=True, text=True, timeout=left, cwd=str(HOME), env={**os.environ, "HOME": str(HOME)})
            if r.returncode == 0 and r.stdout.strip(): return json.loads(r.stdout)
            err = re.match(r"[\w.]*(?:Error|Exception|Interrupt)\b", (r.stderr.strip().splitlines() or [""])[-1])   # the error's name alone: its words can hold a chat's name
            why = f"exit {r.returncode}, {err[0] if err else 'no output' if not r.stdout.strip() else 'no error named'}"
        except (OSError, ValueError, subprocess.TimeoutExpired) as e: why = type(e).__name__
        finally: slots.release()
    else: why = "no free slot"
    print(f"dash: core/{script} gave no answer after {time.time() - t0:.0f} s: {why}", file=sys.stderr, flush=True)

TOLD_S = 30   # seconds one read of core/told.py may take, its wait for a slot included
TOLD, TOLD_MISS, TOLD_BUSY, TOLD_LOCK = {}, {}, {}, threading.Lock()   # chat -> (read at, told.py's answer); -> when its newest read failed; -> the Event that ends the read going on
def told_read(thread):
    """Read core/told.py for one chat. An answer, an empty one too, is kept with its time. A read that fails leaves the copy there was, and that copy's time."""
    now, d = time.time(), None
    try: d = core_json("told.py", "chat", thread, "--json", timeout=TOLD_S, within=TOLD_S) if (HOME / "core/told.py").exists() else {}
    finally:
        with TOLD_LOCK:
            if isinstance(d, dict): TOLD[thread] = now, d; TOLD_MISS.pop(thread, None)
            else: TOLD_MISS[thread] = time.time()
            for k in [k for k in {*TOLD, *TOLD_MISS} if now - max(TOLD.get(k, (0,))[0], TOLD_MISS.get(k, 0)) > 3600]: TOLD.pop(k, None); TOLD_MISS.pop(k, None)
            TOLD_BUSY.pop(thread).set()

def told_now(thread, who=""):
    """What one chat's agents were told at the start, decided without asking and were stopped on (core/told.py).
    Without `who`: the counts, the decisions and the stops, for the side panel's closed rows. With an agent's name: the lines it was
    given, minus the facts about the person and the ask itself, which the panel only counts.
    Only a chat's first read is waited for (5 s on a calm machine, 30 s on a loaded one), by everyone who asks meanwhile. After that the kept
    copy goes out at once with the time it was read (`at`), and one over a minute old is read again behind it and marked `old`, so the page
    asks once more. `failed`: the newest read gave no answer; with a copy to show, the next one waits 30 s. None: no lines to give, that read failed."""
    with TOLD_LOCK:
        now = time.time(); at, d = TOLD.get(thread, (0, None))
        old = d is not None and not who and now - at > 60
        if (d is None or old and now - TOLD_MISS.get(thread, 0) > 30) and thread not in TOLD_BUSY:   # told_read ends with this lock, so it can't be over before its Event stands here
            threading.Thread(target=told_read, args=(thread,), daemon=True).start(); TOLD_BUSY[thread] = threading.Event()
        busy = TOLD_BUSY.get(thread)
    if d is None:
        busy.wait(TOLD_S + 2)
        with TOLD_LOCK: at, d = TOLD.get(thread, (0, None))
        if d is None and who: return None
    failed = d is None or thread in TOLD_MISS; d = d or {}; agents = d.get("agents") or []
    if who: return {"rows": [{k: r.get(k, "") for k in ("k", "t", "src")} for a in agents if a.get("name") == who for r in a.get("rows") or [] if r.get("k") not in ("you", "task")]}
    return {"thread": thread, "at": at, "old": old, "failed": failed, "more": d.get("more") or 0, "agents": [{k: v for k, v in a.items() if k != "rows"} for a in agents]}

def asks_ledger():
    """~/asks.jsonl merged per id the way core/asks.py ledger() merges it: the first record keeps who asked and when, later ones add
    the state, and `updated` / `done_at` are those later records' times. The file itself never carries the two, so a reader that
    takes the last record per id and waits for `done_at` sees no closed ask at all: until 2026-11-11 this page served none, and the
    home's "Finished since your last visit" had no ask in it (simuse reading 20261110-1900)."""
    items = {}
    try: lines = (HOME / "asks.jsonl").read_text(errors="replace").splitlines()
    except OSError: return items
    for line in lines:
        try: r = json.loads(line)
        except ValueError: continue
        if not isinstance(r, dict) or not r.get("id"): continue
        e = items.get(r["id"])
        if e is None: e = items[r["id"]] = dict(r)
        else:
            e.update({k: v for k, v in r.items() if k not in ("id", "at", "by", "post", "when", "ask", "kind")})
            e["updated"] = r.get("updated") or r.get("at")
        if r.get("status") in ("done", "dropped"): e["done_at"] = r.get("done_at") or r.get("at")
        elif r.get("status"): e.pop("done_at", None)   # reopened
    return items


def recap(days):
    """/api/recap?days=N (1-60): the person's asks closed done in the last N days, newest first, with the counts still open and waiting on the person.
    /api/progress keeps only two days of closed asks, so the home's 7- and 30-day view of what got done reads the ledger here. The client buckets by
    its own day (the server doesn't know the person's time zone)."""
    days = max(1, min(60, int(days)))
    cut = datetime.fromtimestamp(time.time() - days * 86400, timezone.utc).isoformat()
    done, open_n, person_n = [], 0, 0
    for r in asks_ledger().values():
        if r.get("kind") in ("direction", "leftover"): continue   # a leftover is an agent's own unfinished step, not something the person asked
        st = r.get("status") or "open"
        if st == "person": person_n += 1
        if st in ("open", "owned", "person"): open_n += 1
        if st == "done" and (r.get("done_at") or "") >= cut:
            done.append({k: r.get(k) for k in ("id", "thread", "post", "ask", "evidence", "done_at")})
    done.sort(key=lambda a: a.get("done_at") or "", reverse=True)
    return {"days": days, "done": done, "open": open_n, "person": person_n}

def progress_state():
    """What /api/progress serves. The scoreboard comes from core/progress.py (a minute or more on a busy machine: cached stale, and
    kept on disk over a restart, so a page doesn't wait), with the last snapshots in ~/progress.jsonl as its trend; the rest is read straight from the ledgers."""
    now = time.time(); day = datetime.now(timezone.utc).date().isoformat()
    board = core_json("progress.py", "progress", "--json", timeout=300)   # 27 s on a calm machine, 113 s at load 93 (2026-12-30); the page shows the kept copy meanwhile
    snaps = []
    try: snaps = [json.loads(l) for l in (HOME / "progress.jsonl").read_text(errors="replace").splitlines()[-48:] if l.strip()]
    except (OSError, ValueError): snaps = []
    if not board and snaps: board = {"now": snaps[-1], "before": snaps[-2] if len(snaps) > 1 else {}, "worse": [], "stale": True}
    asks = []
    for r in asks_ledger().values():
        if r.get("kind") == "direction" or r.get("status") == "dropped": continue
        if r.get("status") == "done" and (r.get("done_at") or r.get("updated") or "") < (datetime.fromtimestamp(now - 2 * 86400, timezone.utc).isoformat()): continue
        asks.append({k: r.get(k) for k in ("id", "when", "thread", "post", "ask", "status", "owner", "evidence", "why", "done_at", "updated")})
    orphaned = core_json("asks.py", "check", "--json", timeout=20) or []
    orphan_ids = {x.get("id") for x in orphaned if isinstance(x, dict)}
    for a in asks: a["orphaned"] = a["id"] in orphan_ids
    imps = []
    for r in last_per_id(HOME / "improvements.jsonl").values():
        imps.append({**{k: r.get(k) for k in ("id", "at", "by", "what", "measure", "baseline", "revisit", "status", "why", "judged_by", "commit", "thread")},
                     "due": r.get("status") == "landed" and (r.get("revisit") or "9999") <= day})
    outs, counts = [], {}
    try:
        for line in (HOME / "outcomes.jsonl").read_text(errors="replace").splitlines()[-600:]:
            try: r = json.loads(line)
            except ValueError: continue
            ended = r.get("ended") or r.get("at") or ""
            try: age = now - datetime.fromisoformat(ended).timestamp()
            except ValueError: continue
            if age > 86400: continue
            counts[r.get("grade", "?")] = counts.get(r.get("grade", "?"), 0) + 1
            outs.append({k: r.get(k) for k in ("key", "name", "thread", "post", "from", "grade", "why", "ended", "by")})
    except OSError: pass
    outs.sort(key=lambda r: r.get("ended") or "", reverse=True)
    return {"at": now, "scoreboard": board, "snapshots": snaps, "asks": asks, "improvements": imps, "outcomes": {"counts": counts, "recent": outs[:80]}}



# ---------- readable thread names (GET /api/thread-names) ----------
# The Slack mirror's indexer names each number thread (modules/slack-mirror/threads.py). The board keeps its ids; the page shows these
# in their place. No mirror, or a database it can't read, means no names, and the page shows ids as it always did.
THREAD_NAMES_DB = Path(os.environ.get("HIVE_MIRROR_STATE", HOME / ".local/state/hive-slack-mirror")) / "threads.db"
THREAD_ID = re.compile(r"[0-9a-f]{12}")
_names = {"mtime": None, "names": {}}

def thread_names():
    """{thread id: name} for number threads, reread only when the indexer's database changes."""
    try: mtime = THREAD_NAMES_DB.stat().st_mtime
    except OSError: return {}
    if mtime != _names["mtime"]:
        db = None
        try:
            db = sqlite3.connect(f"file:{THREAD_NAMES_DB}?mode=ro", uri=True, timeout=2)
            cols = {r[1] for r in db.execute("pragma table_info(label)")}   # "short" is the chat list's 1-3 word name; an older index has only the slug
            q = "select thread, coalesce(nullif(short, ''), name) from label" if "short" in cols else "select thread, name from label"
            names = {t: n for t, n in db.execute(q) if n and THREAD_ID.fullmatch(t)}
        except sqlite3.Error: return _names["names"]
        finally:
            if db: db.close()
        _names.update(mtime=mtime, names=names)
    return _names["names"]


# ---------- threads an agent brought up for the person (GET /api/shown) ----------
# `hive show THREAD --why ...` appends to ~/.hive/shown.jsonl; the page shows the ones whose time isn't up as "Brought up for you".
LOADTIMES = STATE / "loadtimes.jsonl"  # first-load figures the app reports from the person's own browser (R69)


def record_loadtime(d, route):
    """One line per report: how long the page took to reach the chat in a real browser, so a slow load through the public name is measured, not guessed."""
    keep = {k: round(float(d[k])) for k in ("ttfb", "dom", "boot", "chat", "load", "files", "bytes", "width") if isinstance(d.get(k), (int, float)) and not isinstance(d.get(k), bool)}
    if not keep or any(v < 0 or v > 10**9 for v in keep.values()): raise ValueError("no figures")
    keep.update(t=time.strftime("%Y-%m-%dT%H:%M:%S"), route=route, cold=d.get("cold") is True, hidden=d.get("hidden") is True)
    if d.get("nobox") is True: keep["nobox"] = True   # R-1128-a: the page had no prompt box, so there is no chat time
    if d.get("rootbox") is True: keep["rootbox"] = True   # R-1205-a: the box was root's framed one (outside, k3014), drawn but its contents maybe not loaded
    if isinstance(d.get("page"), str) and re.fullmatch(r"#[A-Za-z~_-]{0,20}", d["page"]): keep["page"] = d["page"]
    LOADTIMES.parent.mkdir(parents=True, exist_ok=True)
    try: lines = LOADTIMES.read_text().splitlines()
    except OSError: lines = []
    # the last 200 of each way in: test browsers on this machine start about 140 times a day, and in two days none of the owner's own starts was left
    same = [i for i, l in enumerate(lines) if f'"route": {json.dumps(route)}' in l]; gone = set(same[:-199]); lines = [l for i, l in enumerate(lines) if i not in gone]
    LOADTIMES.write_text("\n".join(lines + [json.dumps(keep)]) + "\n")
    return {"ok": True}


def note_zone(name):
    """The zone of the browser the owner opened the app in, for the times agents write them (core/zone.py reads it after ~/.hive/zone, the one they
    chose). A new owner in Vancouver was written the machine's New York times (goal-to-board run 3b). UTC is what a browser that hides its zone
    says, so it isn't kept. Never raises: the page's report matters more."""
    try:
        if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z]+(?:/[A-Za-z0-9_+-]+){1,2}", name) or name.startswith("Etc/"): return
        from zoneinfo import ZoneInfo
        ZoneInfo(name)
        f = STATE / "zone.seen"
        if f.exists() and f.read_text().strip() == name: return
        t = f.with_name(f"zone.seen.{os.getpid()}.{threading.get_ident()}.tmp"); t.write_text(name + "\n"); t.replace(f)
    except Exception: pass   # a zone this machine doesn't know (ZoneInfoNotFoundError is a KeyError), a full disk


SLOW_ANSWERS = STATE / "slow-answers.jsonl"  # reads that kept a page waiting; core/watchdog.py check_slow_pages reads it
SLOW_ANSWER_S = 5.0
_slow_lock = threading.Lock()


def slow_name(path):
    """An address cut to what says which read it was: /api/ or /home/ and up to two plain words, else the first folder. No query, file name or share key."""
    seg = path.partition("?")[0].split("/")[1:]
    keep = seg[:3] if seg[0] in ("api", "home") else seg[:1]
    return "/" + "/".join(x if re.fullmatch(r"[a-z0-9_-]{0,24}", x) else "*" for x in keep)


def record_slow(path, route, secs, status, agent=""):
    """One line per read whose answer took SLOW_ANSWER_S or more to begin. `browser` is False for curl and headless Chrome, which are agents. Never raises: the answer matters more than the line."""
    if secs < SLOW_ANSWER_S: return
    row = {"t": round(time.time()), "path": slow_name(path), "route": route, "s": round(secs, 1), "status": int(status),
           "browser": "Mozilla/" in (agent or "") and "Headless" not in agent}
    try:
        with _slow_lock:
            SLOW_ANSWERS.parent.mkdir(parents=True, exist_ok=True)
            if SLOW_ANSWERS.exists() and SLOW_ANSWERS.stat().st_size > 400_000:
                tmp = SLOW_ANSWERS.with_suffix(".tmp"); tmp.write_text("\n".join(SLOW_ANSWERS.read_text().splitlines()[-1000:]) + "\n"); os.replace(tmp, SLOW_ANSWERS)
            with open(SLOW_ANSWERS, "a") as f: f.write(json.dumps(row) + "\n")
    except (OSError, ValueError): pass


INKLOG = STATE / "inklog.jsonl"  # the whiteboard's own log from the person's browser: stalls, ignored pen touches, cancelled gestures (web/js/ink/stall.js)


def record_inklog(d, route):
    """A batch of whiteboard log events, kept so an agent can see where writing froze (the person, 12011723976c). Numbers and short
    words only: each event is cut to 2 kB and a batch to 60 events; the file keeps its last 4000 lines."""
    evs = d.get("events")
    if not isinstance(evs, list) or not evs: raise ValueError("no events")
    lines = []
    for e in evs[:60]:
        if not isinstance(e, dict): continue
        t = json.dumps({**e, "route": route, "rx": time.strftime("%Y-%m-%dT%H:%M:%S")}, default=str)
        if len(t) <= 2000: lines.append(t)
    if not lines: raise ValueError("no events")
    INKLOG.parent.mkdir(parents=True, exist_ok=True)
    try: old = INKLOG.read_text().splitlines()[-(4000 - len(lines)):]
    except OSError: old = []
    INKLOG.write_text("\n".join(old + lines) + "\n")
    return {"ok": True}


_page_errors, _page_errors_lock = {"at": {}, "last": []}, threading.Lock()
PAGE_ERROR_NAMES = frozenset("Error TypeError ReferenceError SyntaxError RangeError URIError EvalError AggregateError InternalError DOMException AbortError NotFoundError NotAllowedError NotSupportedError InvalidStateError QuotaExceededError SecurityError DataCloneError HierarchyRequestError InvalidCharacterError NetworkError TimeoutError DataError IndexSizeError LoadError".split())
# The words browsers write their own messages with. Any other word stays only when it stands in the code at the place that failed.
PAGE_ERROR_WORDS = frozenset("""a access accessed after already an and any appear argument arguments array as assignment at base be been before big call callback called can can't cannot child circular class clone cloned closed configurable
constant constructor convert converting could currently cyclic dynamically decode declaration defined delete deleted descriptor did does doesn't don't element empty end error evaluating exceeded execute exist expected export extensible failed fetch fetched find for
found from function get getter global group has have identifier if import imported in index initialization initialize initialized input instance int integer invalid is isn't it iterable iterator json json.parse key left length lexical literal load loading long loop malformed many match maximum
media missing module must name negative network new no node not null number object of on one only operation or out outside parameter parse permission play position primitive private properties property prototype provided read reading recursion redeclaration regular
rejection remove removed request requested required response result returned separator sequence set setter size stack storage string strict structure super symbol take target than that the this to token too type undefined
unexpected unhandled unicode uri use used user valid value variable was when while with without write zero""".split())


def page_error_file(path):
    """(the file on disk, what to call it) of an address a page's error names, or None: only files these pages are made of."""
    pages = {"/": "index.html", "/index.html": "index.html", "/call/": "call.html", **dict.fromkeys(DISPLAY_PAGES, "display.html")}
    if not isinstance(path, str) or len(path) > 200: return None
    if path in pages: return UI_DIR / pages[path], pages[path]
    if not re.fullmatch(r"/[A-Za-z0-9_./-]+\.(?:js|mjs|css)", path): return None
    spots = [(UI_DIR, path[1:])]
    for root, rel in spots:
        f = (root / rel).resolve()
        if f.is_relative_to(root.resolve()) and f.is_file(): return f, rel
    return None


def page_error_words(message, near):
    """A browser's error message with every word that isn't its own or the code's turned into "…": a message can quote what is on the page."""
    code = set(re.findall(r"[A-Za-z_$][\w$]*", near))
    def keep(m):
        w = m[0].replace("’", "'")
        if w.isspace(): return " "
        return w if w in "().:'\"" or w.lower() in PAGE_ERROR_WORDS or all(x in code for x in w.split(".")) else "…"
    out = re.sub(r"\s+|[^\W\d][\w$]*(?:['’.][^\W\d][\w$]*)*|\d\w*|.", keep, message[:300], flags=re.S)
    return re.sub(r"…[…\s]*…", "…", out).strip()[:200]


def record_page_error(d, route, agent=""):
    """An error a page threw (web/js/core/pageerror.js), as one line in this service's own log, where core/watchdog.py finds the ones that keep
    coming. It names our file and line and never the page's text. Once a minute for each place, at most 20 in ten minutes."""
    frames = [f for f in d.get("frames") or [] if isinstance(f, dict)][:4] if isinstance(d.get("frames"), list) else []
    num = lambda v: v if type(v) is int and 0 <= v < 10**7 else 0
    place = near = ""
    for f in frames:
        got = page_error_file(f.get("file"))
        if not got: continue
        line = num(f.get("line")); place = f"{got[1]}:{line}:{num(f.get('col'))}"
        if got[0] and got[0].suffix != ".html":   # a page goes out with lines added, so its numbers aren't the file's
            near = "\n".join(got[0].read_text(errors="replace").splitlines()[max(0, line - 3):line + 2])
        break
    name = d["name"] if isinstance(d.get("name"), str) and d["name"] in PAGE_ERROR_NAMES else "Error"
    message = d.get("message") if isinstance(d.get("message"), str) else ""
    gone = d.get("missing") if isinstance(d.get("missing"), str) else ""
    text, net = page_error_words(message, near), False
    if gone:   # a file that didn't come: ours to fix when it isn't on the disk, the connection's doing when it is
        got = page_error_file(gone); net = bool(got)
        text = f"{'did not arrive' if got else 'no such file'}: {got[1] if got else gone if re.fullmatch(r'/[A-Za-z0-9_./-]{1,80}[.](?:js|mjs|css)', gone) else '…'}"
    elif name in ("AbortError", "NetworkError") or re.match(r"Failed to fetch|Load failed|NetworkError|The network connection was lost", message): net = True
    if not place and not text: raise ValueError("no error")
    page = page_error_file(d.get("page")); view = d.get("view") if isinstance(d.get("view"), str) and re.fullmatch(r"[A-Za-z~_-]{1,20}", d["view"]) else ""
    where = (page[1] if page else "a page") + (f" #{view}" if view else "")
    ua = agent or ""; browser = next((n for k, n in (("Headless", "headless"), ("Edg/", "Edge"), ("Firefox/", "Firefox"), ("Chrome/", "Chrome"), ("CriOS/", "Chrome iOS"), ("Safari/", "Safari")) if k in ua), "other")
    now, key = time.time(), (name, place or text)
    with _page_errors_lock:
        at, last = _page_errors["at"], [t for t in _page_errors["last"] if now - t < 600]
        for k in [k for k, t in at.items() if now - t >= 60]: del at[k]
        _page_errors["last"] = last
        if key in at or len(last) > 20: return {"ok": True}
        at[key] = now; last.append(now); full = len(last) > 20
    # Without "Error:" the watchdog passes a line by: a dropped connection is no fault in the code.
    said = "page errors: over 20 in ten minutes, the rest aren't written" if full else f"page {'lost the network' if net else 'error'} {name}{',' if net else ':'} {text or '…'} at {place or 'no known place'} ({where}, {browser}, {route})"
    print(said, file=sys.stderr, flush=True)
    return {"ok": True}


def record_opened(d, route):
    """The person opened a thread in the app (the client sends {thread} on open). Turns "never came back" in the fade replay
    (projects/rsi-lab/thread-retire) from an upper bound into a count. The thread name only, never its text."""
    th = str(d.get("thread") or "")
    if not THREAD_NAME.fullmatch(th): raise ValueError("a thread name is letters, digits and . _ : -")
    THREAD_OPENED.parent.mkdir(parents=True, exist_ok=True)
    stay = {"stay": True} if d.get("stay") is True else {}   # an answer landed while the chat was already on their screen (web/js/core/answers.js)
    with THREAD_OPENED.open("a") as f: f.write(json.dumps({"at": round(time.time(), 3), "thread": th, "from": "app", "route": route, **stay}) + "\n")
    return {"ok": True}


_OPENED = {"sig": None, "v": {}}


def opened_at(days=14):
    """{thread: ms} when the person last had each chat open, on any device, over the last days: the list stops marking an answer they have seen."""
    try: st = THREAD_OPENED.stat()
    except OSError: return {}
    sig = (st.st_ino, st.st_size, st.st_mtime_ns, int(time.time() // 3600))
    if _OPENED["sig"] != sig:
        v, old = {}, time.time() - days * 86400
        try:
            with THREAD_OPENED.open("rb") as f: f.seek(max(0, st.st_size - 2_000_000)); lines = f.read().split(b"\n")
        except OSError: return {}
        for ln in lines:
            try: r = json.loads(ln); at = float(r["at"]); th = str(r["thread"])
            except (ValueError, KeyError, TypeError): continue   # the first line may be cut
            if at > old: v[th] = max(v.get(th, 0), int(at * 1000))
        _OPENED.update(sig=sig, v=v)
    return _OPENED["v"]


TIPS_FILE = STATE / "tips-dismissed.json"   # which tips the person closed: ["day2_second_job", ...]
TIP_TEXT = {  # one plain sentence each (wording rules: kb/user-wording.md); the label is the app's own word
    "day2_second_job": "Try a second job: start a New conversation and another agent takes it on. You can close this page, they'll carry on.",
    "day5_come_back": "Want your phone to tell you when an agent needs you? Turn on Phone alerts in Settings.",
}

def tip_pick(days, started, jobs, dismissed=(), phone_on=False):
    """drafts/day_tips.py in the hive-gtm project: which tip, if any."""
    if started and 2 <= days <= 4 and jobs == 1 and "day2_second_job" not in dismissed: return "day2_second_job"
    if started and days >= 5 and jobs >= 2 and not phone_on and "day5_come_back" not in dismissed: return "day5_come_back"
    return None

def tip_now(now=None):
    """/api/tip: {"tip": key or None, "text": ...}. Counts only: days since the install marker, the person's own conversations on the board, the Phone alerts switch."""
    try: days = int(((now or time.time()) - INSTALLED.stat().st_mtime) // 86400)
    except OSError: return {"tip": None}   # not an installed Hive (Hive's own dash): no tips
    if days < 2: return {"tip": None}
    jobs = person_jobs(stop=2)
    try: dismissed = json.loads(TIPS_FILE.read_text())
    except (OSError, ValueError): dismissed = []
    k = tip_pick(days, jobs >= 1, jobs, dismissed if isinstance(dismissed, list) else [], bool(PHONE.view().get("on")))
    return {"tip": k, "text": TIP_TEXT.get(k)}

_THREAD = re.compile(rb'"thread": ?"([^"]*)"')
def person_threads(stop=None):
    """Jobs the person started: conversations whose first post is from the person (what the app calls startedByPerson).
    A run count (log.jsonl "start") is not that: every reply resumes a run, and wardens and timers start runs of their own."""
    seen, out = set(), set()
    try:
        with open(BOARD, "rb") as f:
            for line in f:
                m = _THREAD.search(line)
                if not m or m[1] in seen: continue
                seen.add(m[1])
                try: e = json.loads(line)
                except ValueError: continue
                if not isinstance(e, dict) or e.get("from") != "person": continue
                out.add(str(e.get("thread")))
                if stop and len(out) >= stop: break
    except OSError: pass
    return out

def person_jobs(stop=None): return len(person_threads(stop))

def away_dismiss():
    (STATE / "away-from").unlink(missing_ok=True); return {"ok": True}

def tip_dismiss(d):
    k = str((d if isinstance(d, dict) else {}).get("tip") or "")
    if k not in TIP_TEXT: raise ValueError("no such tip")
    try: cur = json.loads(TIPS_FILE.read_text())
    except (OSError, ValueError): cur = []
    cur = [x for x in cur if x in TIP_TEXT] if isinstance(cur, list) else []
    if k not in cur: cur.append(k)
    TIPS_FILE.parent.mkdir(parents=True, exist_ok=True); TIPS_FILE.write_text(json.dumps(cur))
    return {"ok": True}


SHOWN = STATE / "shown.jsonl"

def shown_now():
    """Newest entry per thread that is still in time, newest first. Only the thread name, who, why and the end time leave."""
    t = time.time(); best = {}
    try: lines = SHOWN.read_text().splitlines()[-500:]
    except OSError: return []
    for ln in lines:
        try: r = json.loads(ln)
        except ValueError: continue
        if not isinstance(r, dict) or not THREAD_NAME.fullmatch(str(r.get("thread") or "")): continue
        if r.get("dismissed"): best.pop(r["thread"], None); continue   # the person closed it; a later `hive show` brings it back
        try: until, at = float(r["until"]), float(r["at"])
        except (KeyError, TypeError, ValueError): continue
        if until > t: best[r["thread"]] = {"thread": r["thread"], "from": str(r.get("from") or "")[:40], "why": str(r.get("why") or "")[:200], "at": at, "until": until}
    return sorted(best.values(), key=lambda r: -r["at"])

def dismiss_shown(d):
    """The person closed one brought-up thread (POST /api/shown): noted in the same file, so every page drops it."""
    th = str(d.get("thread") or "")
    if not THREAD_NAME.fullmatch(th): raise ValueError("a thread name is letters, digits and . _ : -")
    with open(SHOWN, "a") as f: f.write(json.dumps({"thread": th, "dismissed": True, "at": time.time()}) + "\n")
    return {"ok": True}

# ---------- the checklist: threads the person ticked off on the Where things stand list (POST /api/checklist) ----------
CHECKLIST = STATE / "checklist.json"   # needs_you.CHECKS: {"items": [...]}; agents write it with `hive summary check`

FOCUS_ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,60}")
CHOICE_RE = re.compile(r"(?!.*\b(?:yes|approved?)\s*:)[^\x00-\x1f\x7f\u2028\u2029@`]{1,160}", re.I)   # a choice pressed on a question's card: one plain line, never a mention or a word
# The questions of a choose fence, as the page reads them (web/js/rich/choose_parse.js, same rules, same limits): answers_line finds each pressed
# option in the agent's own post again, so a browser can only send back words the agent wrote, or one plain line typed under Other.
CHOOSE_FENCE = re.compile(r"^[ \t]*(`{3,}|~{3,})[ \t]*choose\b[^\n]*\n([\s\S]*?)\n[ \t]*\1[ \t]*$", re.M)
CHOOSE_OPT = re.compile(r"^\s*(?:[-*]\s+)?(?:\*\*)?\(?([A-H])(\*?)\s*(?:\*\*)?\s*(?:[:)]|\.(?=\s))\s*(?:\*\*)?\s*(\S.*)$")
CHOOSE_REC = re.compile(r"\s*[(\[]\s*recommended\s*[)\]]\s*", re.I)
A_WORD = re.compile(r"\b(?:yes|approved?|standing)\s*:", re.I)   # reads as a word to root: the dash never writes one for the person
ANSWER_OTHER = re.compile(r"(?!\s*$)[^\x00-\x1f\x7f\u2028\u2029@`]{1,500}")
ANSWERS_TAIL = "(The person pressed these answers on the questions' card in the dash. They answer the questions; buying anything or an approval still needs its own word. Not a signed message.)"
ANSWERS_LOCK = threading.Lock()
PRESS_TAIL = "(The person pressed a button for this in the dash, so the words above are the button's and nobody typed them. Buying anything or an approval still needs its own word. Not a signed message.)"
DONE_SAID = {}   # (thread, card key, line) -> (when, what hive post said): a Done or a choice pressed in two tabs posts once

def press_to(th, to=""):
    """The agent told of a press on a card with no agent's post to answer: the one the page names, else the one a message in this conversation reaches, else the last to write
    in it. Never a reviewer: it read one step and is gone. "" for nobody."""
    return next((a for a in (to, thread_agent(th), INDEX.worker.get(th)) if a and AGENT_CODE.fullmatch(a) and not REVIEWER.fullmatch(a)), "")

def press_words(text):
    """What a button asks an agent to do, for the line the dash posts about the press, or ValueError. Its lines and its `commands` stay as they are; a name in it wakes
    nobody, and nothing in it reads to root as a word."""
    t = "\n".join(re.sub(r"[\x00-\x1f\x7f\u2028\u2029]+", " ", ln).rstrip() for ln in str(text or "").replace("\r", "").split("\n")).strip()
    if not isinstance(text, str) or not t or len(t) > 3000: raise ValueError("this button has no words to send")
    t = "".join(x if i % 2 else x.replace("@", "").replace("`", "") for i, x in enumerate(re.split(r"(`[^`\n]+`)", t)))   # core/hive CODE: a name in backticks calls nobody
    while A_WORD.search(t): t = A_WORD.sub(lambda m: m[0][:-1], t)
    return t

def card_words(text):
    """What a pressed card said, for the end of the line the dash posts about it: one line, with no name that wakes someone and nothing root reads as a word."""
    t = re.sub(r"[\x00-\x1f\x7f\u2028\u2029@`]+", " ", str(text or "")[:2000])
    while A_WORD.search(t): t = A_WORD.sub(lambda m: m[0][:-1], t)
    t = " ".join(t.split())
    return t if len(t) <= 240 else t[:239].rstrip() + "\u2026"

def choose_fences(text):
    """The choose fences in a post: for each, its questions in order as [(question, {letter: label})]."""
    out = []
    for m in CHOOSE_FENCE.finditer(str(text or "").replace("\r", "")):
        qs = []
        for raw in m[2].split("\n"):
            ln = raw.strip()
            if not ln or (not qs and re.match(r"title\s*:", ln, re.I)): continue
            o = CHOOSE_OPT.match(ln)
            if qs and o:
                rest = CHOOSE_REC.sub(" ", o[3].replace("**", "").strip(), count=1).strip()
                cut = re.match(r"(.*?)\s+(?:\||—|–|--)\s+(.*)$", rest)
                label = (cut[1] if cut else rest).strip()
                if label: qs[-1][1].setdefault(o[1], label[:200])
            elif ln.startswith("?") or ((not qs or qs[-1][1]) and ln.endswith("?") and not o):
                q = re.sub(r"^\*\*(.*)\*\*$", r"\1", re.sub(r"^\?\s*", "", ln)).strip()
                if q: qs.append((q[:300], {}))
        if qs: out.append(qs)
    return out

def answers_line(text, picks):
    """What the person's presses say, as the page's own answersText writes it, or ValueError. picks: one a question, in the fence's order:
    {q, key, label}, {q, other}, {q} for "Not sure, you decide", or {q, none: true} for a question left open, which not all of them can be."""
    if not isinstance(picks, list) or not 1 <= len(picks) <= 12 or not all(isinstance(x, dict) and isinstance(x.get("q"), str) for x in picks): raise ValueError("bad answers")
    qs = next((f for f in choose_fences(text) if [q for q, _ in f] == [x["q"] for x in picks]), None)
    if not qs: raise ValueError("those questions aren't in that message")
    if all(x.get("none") is True for x in picks): raise ValueError("no question is answered")
    says = []
    for (q, opts), x in zip(qs, picks):
        if "other" in x:
            w = x["other"]
            if not isinstance(w, str) or not ANSWER_OTHER.fullmatch(w): raise ValueError("that answer has to be sent as a message")
            w = f"Other: {w.strip()}"
        elif "key" in x:
            if not isinstance(x["key"], str) or opts.get(x["key"]) is None or opts[x["key"]] != x.get("label"): raise ValueError("that option isn't in that message")
            w = f"{x['key']} · {opts[x['key']]}"
        else: w = "(no answer)" if x.get("none") is True else "Not sure, you decide"
        if "@" in q + w or A_WORD.search(q + "\n" + w): raise ValueError("that answer has to be sent as a message")   # a name would wake someone; a "yes:" is the person's to write
        says.append(f"{q} → {w}")
    return "My answers:\n" + "\n".join(says if len(says) == 1 else [f"{i}. {w}" for i, w in enumerate(says, 1)])

def post_and_reply(pid):
    """The board's post with this id, and the dash's newest reply to it (or None): read from the board's end back to the post, so a question days old is found."""
    if str(HOME / "core") not in sys.path: sys.path.insert(0, str(HOME / "core"))
    from memory import backwards
    key, last = pid.encode(), None
    for ln in backwards(BOARD):
        if key not in ln: continue
        try: p = json.loads(ln)
        except ValueError: continue
        if not isinstance(p, dict): continue
        if p.get("id") == pid: return p, last
        if last is None and p.get("from") == "dash" and p.get("reply_to") == pid: last = p
    return None, last

def focus_new_id(name):
    """An id for a focus named from the page: the name's letters as a slug, never one in use or retired (focus.py new on a used id renames it,
    on a retired one brings its old chats back), "group" when the name has no Latin letters."""
    import unicodedata
    base = re.sub(r"[^a-z0-9]+", "-", unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()).strip("-")[:30].strip("-")
    if not re.fullmatch(r"[a-z][a-z0-9-]{1,40}", base): base = ("g-" + base if base else "group")[:30].strip("-")
    used = {"misc"}
    try:
        for line in (STATE / "focus.jsonl").read_text().splitlines():
            try: r = json.loads(line)
            except ValueError: continue
            if isinstance(r, dict) and r.get("kind") == "focus" and r.get("id"): used.add(str(r["id"]))
    except OSError: pass
    try: used |= {str(f.get("id")) for f in json.loads(subprocess.run([sys.executable, "-I", str(HOME / "core" / "focus.py"), "list", "--json"], capture_output=True, text=True, timeout=30).stdout or "[]")}   # the person's priorities too, which aren't records
    except (ValueError, subprocess.SubprocessError, AttributeError): pass
    fid, n = base, 2
    while fid in used: fid, n = f"{base}-{n}", n + 1
    return fid

def track_new_id(fid, name):
    """An id for a track named from a project page: the name as a slug, never one the project used before (focus.py track on a retired id would
    bring back the chats filed under it), "track" when the name has no Latin letters."""
    import unicodedata
    base = re.sub(r"[^a-z0-9]+", "-", unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()).strip("-")[:30].strip("-")
    if not re.fullmatch(r"[a-z][a-z0-9-]{1,40}", base): base = ("t-" + base if base else "track")[:30].strip("-")
    used = set()
    try:
        for line in (STATE / "focus.jsonl").read_text().splitlines():
            try: r = json.loads(line)
            except ValueError: continue
            if isinstance(r, dict) and r.get("kind") == "track" and r.get("focus") == fid and r.get("id"): used.add(str(r["id"]))
    except OSError: pass
    tid, n = base, 2
    while tid in used: tid, n = f"{base}-{n}", n + 1
    return tid

def foci_retired(live):
    """The foci retired from the page or with hive focus new ID --off and not made again: [{id, name, at}], newest first, at most 30 (E201g,
    GAPS row 28: a group let go by mistake comes back with its chats, because focus.py new on a retired id keeps its old tags)."""
    last = {}
    if Path(__file__).with_name("pjmove.py").exists(): rows = pjmove_mod().focus_rows(HOME)
    else:   # the release leaves pjmove.py out
        try: lines = (STATE / "focus.jsonl").read_text().splitlines()
        except OSError: lines = []
        rows = []
        for line in lines:
            try: r = json.loads(line)
            except ValueError: continue
            if isinstance(r, dict) and r.get("kind") == "focus" and r.get("id"): rows.append((str(r["id"]), r.get("name"), r.get("at"), r.get("from"), bool(r.get("off"))))
    for fid, name, at, _, off in rows:
        was = last.get(fid, {}); last[fid] = {"id": fid, "name": was.get("name") or fid if off else name or was.get("name") or fid, "off": off, "at": at}
    out = [x for x in last.values() if x["off"] and x["id"] not in live and x["id"] != "misc"]
    def when(x):
        try: return float(x.get("at") or 0)
        except (TypeError, ValueError): return 0.0
    out.sort(key=when, reverse=True)
    return [{"id": x["id"], "name": x["name"], "at": x.get("at")} for x in out[:30]]

def focus_name_taken(name, live, but=None):
    """A live focus other than `but` already called `name`, case and spacing aside (E201g: two groups both called "Garden" can't be told apart)."""
    key = " ".join(name.split()).casefold()
    if key in ("other", "chats"): return {"id": "misc", "name": "Other"}   # the list's own group for chats in no focus ("Chats" in the new look); a second heading of that name couldn't be told apart
    for f in live:
        if str(f.get("id")) != but and " ".join(str(f.get("name") or "").split()).casefold() == key: return f
    return None

def focus_live():
    try: return json.loads(subprocess.run([sys.executable, "-I", str(HOME / "core" / "focus.py"), "list", "--json"], capture_output=True, text=True, timeout=30).stdout or "[]")
    except (ValueError, subprocess.SubprocessError, AttributeError): return []

def focus_do(d, full=True, driven=False):
    """POST /api/focus: put a thread in a focus ({thread, focus}) or take it out ({thread, off: true}); focus.py keeps the record (hive focus tag).
    {order: [focus ids]} sets the order the foci show in, rail and home alike (hive focus order).
    {brief: {focus, text?, files?: [upload refs], drop?: [names]}}: the group's own instructions and files, given to every chat in it (E37, hive focus brief).
    {seen: "<focus id>"} or {seen_home: true}: the person is looking at that focus's page, or at the home (hive focus seen); the answer's
    `look` is the record now ({at, start, base, since}), which the page takes as it is, so no browser's clock is in it. The pages
    mark what is newer than their last look, so only the owner's look counts: a limited sign-in's is answered and not kept, and nor is one
    from a browser a script drives (driven: the tests and the agents' screenshots sign in as the owner; the page holds back too, core/foci.js canSee).
    full: the sign-in may change settings; a group's instructions steer every agent in it, so a limited one can't."""
    if "seen" in d or d.get("seen_home"):
        home = d.get("seen_home") is True; key = None if home else str(d.get("seen") or "").lower()   # the home is its own key: a focus may be called home
        if not home and not FOCUS_ID.fullmatch(key): raise ValueError("bad focus")
        if not full or driven: return {"ok": True, "seen": key, "home": home, "noted": False}
        r = subprocess.run(["nice", "-n", "15", sys.executable, "-I", str(HOME / "core" / "focus.py"), "seen", "--home" if home else key, "--json"], capture_output=True, text=True, timeout=30, env={**os.environ, "HIVE_NAME": "person"})
        if r.returncode: raise ValueError((r.stderr or r.stdout or "focus.py failed").strip()[:200])
        try: out = json.loads(r.stdout)
        except ValueError: out = {}
        noted, look = out.get("noted") is True, out.get("seen") if isinstance(out.get("seen"), dict) else None   # not noted: one record a minute at most, and nothing changed
        # The look goes into the held list as it is: a fresh read of every focus took 2 to 9 s, and each look made the next page wait on one (review, 2026-11-16).
        if noted and look: foci_c.patch(lambda v: foci_look(v, None if home else key, look))
        elif noted: foci_c.t = 0
        return {"ok": True, "seen": key, "home": home, "noted": noted, "look": look}
    if "brief" in d:
        if not full: raise ValueError("only a full sign-in can change a group's instructions")
        x = d.get("brief") if isinstance(d.get("brief"), dict) else {}
        fid = str(x.get("focus") or "").lower()
        if not FOCUS_ID.fullmatch(fid): raise ValueError("bad focus")
        args = ["brief", fid]
        if "text" in x:
            if not isinstance(x["text"], str) or len(x["text"]) > 4000: raise ValueError("a group's instructions take 4000 characters at most")
            args.append("--set")
        refs = [UPLOAD_REF.fullmatch(str(u)) for u in x.get("files") or []]
        if not all(refs) or len(refs) > 10: raise ValueError("a file wasn't recognised")
        paths = [INCOMING / m[1] / m[2] for m in refs]
        if not all(q.is_file() and not q.is_symlink() for q in paths): raise ValueError("a file is gone; add it again")
        for q in paths: args += ["--file", str(q)]
        for n in x.get("drop") or []:
            n = Path(str(n)).name
            if not n or n.startswith("-"): raise ValueError("bad file name")
            args += ["--drop", n]
        if len(args) == 2: raise ValueError("nothing to change")
        r = subprocess.run(["nice", "-n", "15", sys.executable, "-I", str(HOME / "core" / "focus.py")] + args, input=x.get("text") or "", capture_output=True, text=True, timeout=30, env={**os.environ, "HIVE_NAME": "person"})
        if r.returncode: raise ValueError((r.stderr or r.stdout or "focus.py failed").strip()[:200])
        for q in paths: shutil.rmtree(q.parent, ignore_errors=True)
        foci_c.t = 0
        return {"ok": True, "focus": fid, "said": r.stdout.strip()}
    if "order" in d:
        ids = d.get("order")
        if not isinstance(ids, list) or not ids or len(ids) > 60 or not all(isinstance(i, str) and FOCUS_ID.fullmatch(i) for i in ids): raise ValueError("bad order")
        r = subprocess.run(["nice", "-n", "15", sys.executable, "-I", str(HOME / "core" / "focus.py"), "order"] + ids, capture_output=True, text=True, timeout=30)
        if r.returncode: raise ValueError((r.stderr or r.stdout or "focus.py failed").strip()[:200])
        foci_c.t = 0
        return {"ok": True, "order": ids, "said": r.stdout.strip()}
    if "check" in d:   # the focus page's to-do boxes (the person, 110812372f5e: "why can I not click these check marks")
        cid = str(d.get("check") or "")
        if not re.fullmatch(r"c\d{1,6}", cid): raise ValueError("bad check")
        r = subprocess.run(["nice", "-n", "15", sys.executable, "-I", str(HOME / "core" / "focus.py"), "check", "done" if d.get("done") is not False else "untick", cid],
                           capture_output=True, text=True, timeout=30, env={**os.environ, "HIVE_NAME": "person"})
        if r.returncode: raise ValueError((r.stderr or r.stdout or "focus.py failed").strip()[:200])
        foci_c.t = 0
        return {"ok": True, "check": cid, "done": d.get("done") is not False}
    if "later" in d:   # a needs-you item put off: later, moot (not needed) or back (the person, 1108133400fb); focus.py keeps it (hive focus later)
        x = d.get("later") if isinstance(d.get("later"), dict) else {}
        what, key = str(x.get("what") or ""), str(x.get("key") or "")
        if what not in ("later", "moot", "back") or not key or len(key) > 200 or not key.isprintable(): raise ValueError("bad later")
        pick = x.get("choice")   # checked before the card is put away
        if pick is not None and not (isinstance(pick, str) and CHOICE_RE.fullmatch(pick)): raise ValueError("bad choice")
        done, say_th = what == "moot" and x.get("done") is True, str(x.get("done_th") or x.get("th") or "")   # say_th: a summary line's own conversation, which the card's key doesn't carry
        if done and not (say_th and THREAD_NAME.fullmatch(say_th)): raise ValueError("this item names no conversation to tell")   # before, the card went and the answer with it
        rp = str(x.get("reply") or "") if re.fullmatch(r"[0-9a-f]{12}", str(x.get("reply") or "")) else ""
        to = str(x.get("to") or "") if rp or not done else press_to(say_th, str(x.get("to") or ""))
        if done and pick is not None and not rp and not to: raise ValueError("no agent has written in this conversation yet, so nobody would read it. Press Comment and write it there")
        # the approval still waiting in the chat that this Done settles, as the page names it: an agent's own post there that asks with one line, as Done can't say which of two it means. The page closes it by this id
        card = str(x.get("card") or "") if done and pick is None and re.fullmatch(r"[0-9a-f]{12}", str(x.get("card") or "")) else ""
        if card:
            it = post_and_reply(card)[0] or {}; from foryou import ASKED   # post_and_reply put core on the path
            lines = {w for m in ASKED.finditer(str(it.get("text") or "")) if not (w := m[1].strip()).endswith(("\u2026", "..."))}   # one cut short only speaks of another (js/ui/rootword.js)
            if (it.get("thread") or card) != say_th or it.get("via") or not AGENT_CODE.fullmatch(str(it.get("from") or "")) or len(lines) != 1: card = ""
        args = ["later", what, key]
        if what == "back":   # the ask's own id beside the entry's: an ask they brought back is never folded onto another entry (core/putaway.py)
            if (ask := str(x.get("ask") or "")) and len(ask) <= 200 and ask.isprintable(): args += ["--ask=" + ask, "--text=" + str(x.get("text") or "")[:300].replace("\n", " ")]
        else:
            th, fid = str(x.get("th") or ""), str(x.get("focus") or "").lower()
            if th and THREAD_NAME.fullmatch(th): args += ["--th", th]
            if fid and FOCUS_ID.fullmatch(fid): args += ["--focus", fid]
            args += ["--text=" + str(x.get("text") or "")[:300].replace("\n", " ")]
            if isinstance(x.get("t"), (int, float)) and x["t"] > 0: args += ["--t", str(float(x["t"]))]
        r = subprocess.run(["nice", "-n", "15", sys.executable, "-I", str(HOME / "core" / "focus.py")] + args, capture_output=True, text=True, timeout=30, env={**os.environ, "HIVE_NAME": "person"})
        if r.returncode: raise ValueError((r.stderr or r.stdout or "focus.py failed").strip()[:200])
        foci_c.t = 0
        # Done on a to-do card (the person, 113016409f9c: "done should send the message in thread automatically saying it's done -- like a
        # one line -- and then dismiss the card"). With root's signed box on the page can't post words as the person, so the line goes as
        # "dash", says it was a button press, and is unsigned: it marks a to-do done, it is never an approval.
        if done:
            # with no agent's post to answer (a summary's line, an ask the person's own post stands for) the line named nobody and nothing, so no agent woke: it ends with the card's words
            th, about = say_th, "" if rp else card_words(x.get("say") or x.get("text"))
            cmd = [str(HIVE_BIN), "post", "--as", "dash", "--thread", th] + (["--reply-to", rp] if rp else []) + (["--to", to] if NAME_RE.fullmatch(to) and to not in ("person", "dash") else [])
            line = "✓ Done. The person pressed Done on this item's Needs you card (a button on the dash, not a signed message)."
            # A question's card has its choices as buttons (js/core/choices.js): the press is the answer the agent asked for, and no approval of anything.
            if pick is not None:
                line = f"Answer: {pick}. The person pressed this choice on the question's Needs you card (a button on the dash, not a signed message). It answers the question; buying anything or an approval still needs its own word."
            if card: line += f" It closes the approval asked in message {card}. Nothing is approved."
            if about: line += f" The card says: \u201c{about}\u201d"
            # A limited sign-in's press goes out marked limited, as its words do (person_post, side_ask): memory.outside() counts it outside (G1d).
            # Pressed again within ten minutes (a second tab, a press whose answer got lost): the same line isn't posted twice.
            with ANSWERS_LOCK:
                for k in [k for k, (at, _) in DONE_SAID.items() if time.time() - at > 600]: del DONE_SAID[k]
                if (was := DONE_SAID.get((th, key, line))): return {"ok": True, "later": what, "key": key, "said": was[1]}
                p = subprocess.run(cmd, input=line, text=True, capture_output=True, env={**child_env(), **({"HIVE_POST_VIA": "limited"} if not full else {})}, cwd=str(HOME), timeout=60)
                if p.returncode: return {"ok": True, "later": what, "key": key, "said": "", "err": short(p.stderr, 200) or "the done line didn't post"}
                DONE_SAID[(th, key, line)] = (time.time(), p.stdout.strip())
            return {"ok": True, "later": what, "key": key, "said": p.stdout.strip()}
        return {"ok": True, "later": what, "key": key}
    if "answers" in d:   # {answers: {th, post, picks}}: the questions an agent asked in a choose fence, answered by pressing (the person, 1225203358d7)
        # With root's signed box on, the page can't post words as the person, so the answers go as "dash", say they were pressed and are unsigned:
        # they answer the questions and approve nothing, as a card's one-tap choice above. Sent twice (two tabs, a lost reply), they post once.
        x = d.get("answers") if isinstance(d.get("answers"), dict) else {}
        th, pid = str(x.get("th") or ""), str(x.get("post") or "")
        if not THREAD_NAME.fullmatch(th) or not re.fullmatch(r"[0-9a-f]{12}", pid): raise ValueError("bad answers")
        with ANSWERS_LOCK:
            asked, last = post_and_reply(pid)
            who = str((asked or {}).get("from") or "")
            if not asked or (asked.get("thread") or pid) != th or not AGENT_CODE.fullmatch(who) or asked.get("via"): raise ValueError("that message doesn't ask this")
            line = answers_line(asked.get("text"), x.get("picks")) + "\n\n" + ANSWERS_TAIL
            if last and str(last.get("text") or "").strip().endswith(line): return {"ok": True, "answers": pid, "said": last.get("id"), "already": True}
            p = subprocess.run([str(HIVE_BIN), "post", "--as", "dash", "--thread", th, "--reply-to", pid, "--to", who], input=line, text=True, capture_output=True,
                               env={**child_env(), **({"HIVE_POST_VIA": "limited"} if not full else {})}, cwd=str(HOME), timeout=60)
        if p.returncode: return {"ok": False, "error": short(p.stderr, 200) or "the answers didn't post"}   # not refused: the page keeps them and offers Try again
        got = re.search(r"\b[0-9a-f]{12}\b", p.stdout)
        return {"ok": True, "answers": pid, "said": got[0] if got else ""}
    if "press" in d:   # {press: {th, text}}: a button that has an agent do something ("Have it run", "Start it now", the order of a plan's steps)
        # The words are the button's, so they don't go as the person's own message: "dash" posts them to the conversation's agent and says a button was pressed. They
        # ask for work and approve nothing. Pressed again within ten minutes (a second tab, a lost reply), they post once.
        x = d.get("press") if isinstance(d.get("press"), dict) else {}
        th = str(x.get("th") or "")
        if not THREAD_NAME.fullmatch(th): raise ValueError("this button names no conversation")
        line, to = press_words(x.get("text")) + "\n\n" + PRESS_TAIL, press_to(th)
        if not to: raise ValueError("no agent has written in this conversation yet, so nobody would read it. Write it there as a message")
        with ANSWERS_LOCK:
            for k in [k for k, (at, _) in DONE_SAID.items() if time.time() - at > 600]: del DONE_SAID[k]
            if (was := DONE_SAID.get((th, "press", line))): return {"ok": True, "press": th, "said": was[1], "already": True}
            p = subprocess.run([str(HIVE_BIN), "post", "--as", "dash", "--thread", th, "--to", to], input=line, text=True, capture_output=True, env={**child_env(), **({"HIVE_POST_VIA": "limited"} if not full else {})}, cwd=str(HOME), timeout=60)
            if p.returncode: return {"ok": False, "error": short(p.stderr, 200) or "it didn't post"}
            got = re.search(r"\b[0-9a-f]{12}\b", p.stdout); said = got[0] if got else ""
            DONE_SAID[(th, "press", line)] = (time.time(), said)
        return {"ok": True, "press": th, "said": said}
    if "ask_show" in d:   # an ask core/asklook.py folded, put back by the person: neither it nor the same ask in near words is folded again
        x = d.get("ask_show") if isinstance(d.get("ask_show"), dict) else {}
        i, t = str(x.get("id") or ""), str(x.get("text") or "")[:2100]
        if not i or len(i) > 500 or not t.strip(): raise ValueError("bad ask")
        r = subprocess.run(["nice", "-n", "15", sys.executable, "-I", str(HOME / "core" / "asklook.py"), "show"], input=json.dumps({"id": i, "text": t}), capture_output=True, text=True, timeout=30, env=child_env())
        if r.returncode: raise ValueError((r.stderr or r.stdout or "asklook.py failed").strip()[:200])
        foci_c.t = 0
        return {"ok": True, "shown": i}
    if "asks" in d:   # what the page shows as the person's, in its order: read behind the answer (ask_pass). off: one already put away, which asklook leaves out; held: one an agent put in Later, which only front.py reads
        rows = d.get("asks")
        if not isinstance(rows, list) or len(rows) > 200: raise ValueError("bad asks")
        on = [k for k in ASK_PASS if full and not driven and ask_pass_on(k)]
        rows = [{k: r[k] if k == "t" else str(r[k])[:2100] for k in ("id", "text", "th", "focus", "src", "post", "t", "off", "held") if isinstance(r.get(k), (str, int, float))} for r in rows if isinstance(r, dict)]
        of = {"ask_look": lambda r: not r.get("off"), "putaway_match": lambda r: not r.get("held"), "front_queue": lambda r: True}
        its = {k: [{a: b for a, b in r.items() if a not in ("off", "held")} for r in rows if of[k](r)] for k in on}
        ran = [ask_pass(k, its[k]) for k in on if its[k]]   # one with nothing to read is not waited for
        return {"ok": True, "judging": bool(ran) and all(ran)}
    if "attach" in d:   # {attach: {th, post, who, where, text, kind?, files?}}: a Needs-you line the person commented on from root's signed box
        # Root's box takes no quote (only a post to reply to), so a summary line's words were lost from the comment (the person,
        # 1201005353aa: "comment on needs me ... doesnt attacht the needs me"). Once the signed message posts, the page sends its id and
        # the line; the dash replies to it with the line, as "dash", unsigned and marked as the dash's: context, never an approval.
        x = d.get("attach") if isinstance(d.get("attach"), dict) else {}
        th, pid = str(x.get("th") or ""), str(x.get("post") or "")
        if not THREAD_NAME.fullmatch(th) or not re.fullmatch(r"[0-9a-f]{12}", pid): raise ValueError("bad attach")
        text = str(x.get("text") or "").strip()[:1500]
        if not text: raise ValueError("nothing to attach")
        try:
            with open(BOARD, "rb") as f:
                f.seek(max(0, f.seek(0, 2) - (1 << 20))); tail = f.read().decode("utf-8", "replace").splitlines()
        except OSError: tail = []
        mine = None
        for ln in reversed(tail):
            if pid in ln:
                try: e = json.loads(ln)
                except ValueError: continue
                if e.get("id") == pid: mine = e; break
        if not mine or mine.get("from") != "person" or mine.get("thread") != th: raise ValueError("that message isn't yours in this conversation")
        try: age = time.time() - datetime.fromisoformat(str(mine.get("at")).replace("Z", "+00:00")).timestamp()
        except ValueError: age = 1e9
        if age > 900: raise ValueError("that message is too old to attach to")
        if x.get("kind") == "notes" and "[picture: " not in str(mine.get("text") or ""): raise ValueError("that message doesn't carry the notes")   # never under the next one (12011956c6d9)
        # One attach per message: the box's "posted", its bubble landing and the board (composer.js landNotes) can each send it
        if pid in ATTACHED or any(f'"reply_to": "{pid}"' in ln and '"from": "dash"' in ln and "(Attached by the dash" in ln for ln in tail):
            return {"ok": True, "attached": pid, "already": True}
        where = ", ".join(w for w in (" ".join(str(x.get("who") or "").split())[:80], " ".join(str(x.get("where") or "").split())[:40]) if w)
        quoted = "\n".join("> " + l for l in text.splitlines()[:12])
        line = f"The person's message above answers this item{(' (' + where + ')') if where else ''}:\n{quoted}\n\n(Attached by the dash: the person pressed Comment on the item's Needs you card. Not a signed message.)"
        files = []
        if x.get("kind") == "feedback":   # the feedback form, written in root's box (aff3f 12011209a82e): the page it was on and its screenshot
            refs = [UPLOAD_REF.fullmatch(str(u)) for u in (x.get("files") or [])[:4]] if isinstance(x.get("files"), list) else []
            if not all(refs): raise ValueError("an attachment wasn't recognised")
            files = [INCOMING / m[1] / m[2] for m in refs]
            if not all(f.is_file() and not f.is_symlink() for f in files): raise ValueError("an attachment is gone")
            page = " ".join(str(x.get("where") or "").split())[:40]
            line = (f"Feedback on the app, from the {page or 'home'} page: the person's message above." + (" Their screenshot is attached. The app can't copy the message box, so the one in the picture is drawn in, without its buttons." if files else "")
                    + "\n\n(Attached by the dash: the person sent it from the feedback form. Not a signed message.)")
        elif x.get("kind") == "notes":   # the file preview's boxes, sent through root's box (markup.js viaBox): the notes are in the signed message, their pictures come here
            refs = [UPLOAD_REF.fullmatch(str(u)) for u in (x.get("files") or [])[:20]] if isinstance(x.get("files"), list) else []
            if not refs or not all(refs): raise ValueError("an attachment wasn't recognised")
            files = [INCOMING / m[1] / m[2] for m in refs]
            if not all(f.is_file() and not f.is_symlink() for f in files): raise ValueError("an attachment is gone")
            name = " ".join(str(x.get("where") or "").split())[:40]
            line = (f"Pictures of the boxes in the person's notes above{(' on ' + name) if name else ''}: one per box, named by note number and page."
                    "\n\n(Attached by the dash: the person drew the boxes in the file preview. Not a signed message.)")
        elif x.get("kind") == "file":   # the file editor's Ask, written in root's box (aff3f 1201122454c8): a path is context, not an instruction
            path = text.splitlines()[0].strip()
            if not re.fullmatch(r"~/[\w./ +@-]{1,300}", path) or ".." in path.split("/"): raise ValueError("bad file path")
            line = (f"About {path}, open in the dash editor: the person's message above is about this file. Edit the file in place; the editor picks up the change and keeps every version."
                    "\n\n(Attached by the dash: the person asked from the file editor. Not a signed message.)")
        to = next((str(t).lstrip("@") for t in (mine.get("to") or []) if NAME_RE.fullmatch(str(t).lstrip("@")) and str(t).lstrip("@") not in ("person", "dash")), "")
        cmd = [str(HIVE_BIN), "post", "--as", "dash", "--thread", th, "--reply-to", pid] + [a for f in files for a in ("--file", str(f))] + (["--to", to] if to else [])   # to the agent the message went to, as the Done line does
        # The line quotes words a limited sign-in may have typed: it goes out marked limited when the sign-in or the message it attaches to is,
        # so memory.outside() counts it outside (G1d) and a dash post can't carry a limited user's words in as inside ones.
        env = {**child_env(), **({"HIVE_POST_VIA": "limited"} if not full or mine.get("via") == "limited" else {})}
        with ATTACH_LOCK:
            if pid in ATTACHED: return {"ok": True, "attached": pid, "already": True}
            p = subprocess.run(cmd, input=line, text=True, capture_output=True, env=env, cwd=str(HOME), timeout=60)
            if p.returncode and to: p = subprocess.run(cmd[:-2], input=line, text=True, capture_output=True, env=env, cwd=str(HOME), timeout=60)   # a name hive won't take: the thread still gets it
            if not p.returncode: ATTACHED.add(pid)
        print(f"attach {x.get('kind') or 'quote'} to {pid}: {'failed: ' + short(p.stderr, 200) if p.returncode else 'posted'} ({len(files)} files)", file=sys.stderr, flush=True)
        if p.returncode: raise ValueError(short(p.stderr, 200) or "the line didn't post")
        return {"ok": True, "attached": pid, "said": p.stdout.strip()}
    if "new" in d:   # {new: {name, thread?}}: a focus made from a move list, and the chat moved into it (E201c, GAPS row 28: a newcomer has none to move into)
        x = d.get("new") if isinstance(d.get("new"), dict) else {}
        name = " ".join(str(x.get("name") or "").split())[:80]; th = str(x.get("thread") or "").strip()
        if not name or not name.isprintable(): raise ValueError("give it a name first")
        if th and not THREAD_NAME.fullmatch(th): raise ValueError("bad thread")
        if focus_name_taken(name, focus_live()): raise ValueError(f"one called {name} already exists; pick another name")
        fid = focus_new_id(name)
        r = subprocess.run(["nice", "-n", "15", sys.executable, "-I", str(HOME / "core" / "focus.py"), "new", fid, name], capture_output=True, text=True, timeout=30, env={**os.environ, "HIVE_NAME": "person"})
        if r.returncode: raise ValueError((r.stderr or r.stdout or "focus.py failed").strip()[:200])
        if th:
            r = subprocess.run(["nice", "-n", "15", sys.executable, "-I", str(HOME / "core" / "focus.py"), "tag", th, fid], capture_output=True, text=True, timeout=30, env={**os.environ, "HIVE_NAME": "person"})
            if r.returncode: raise ValueError((r.stderr or r.stdout or "focus.py failed").strip()[:200])
        foci_c.t = 0
        return {"ok": True, "focus": fid, "name": name, "thread": th or None}
    if "track" in d:   # {track: {focus, name}}: a new track in a project from its page's New track (D25, k3586/k3653): a lane with no chat of its own yet
        if not full: raise ValueError("only a full sign-in can add a track")
        x = d.get("track") if isinstance(d.get("track"), dict) else {}
        fid = str(x.get("focus") or "").strip().lower(); name = " ".join(str(x.get("name") or "").split())[:80]
        if not FOCUS_ID.fullmatch(fid) or fid == "misc": raise ValueError("bad focus")
        if not name or not name.isprintable(): raise ValueError("give the track a name")
        f = next((f for f in focus_live() if str(f.get("id")) == fid), None)
        if not f: raise ValueError("that project is gone; reload the page")
        if any(str(t.get("name") or "").casefold() == name.casefold() for t in f.get("tracks") or []): raise ValueError(f"a track called {name} is already in this project; pick another name")
        tid = track_new_id(fid, name)
        r = subprocess.run(["nice", "-n", "15", sys.executable, "-I", str(HOME / "core" / "focus.py"), "track", fid, tid, name], capture_output=True, text=True, timeout=30, env={**os.environ, "HIVE_NAME": "person"})
        if r.returncode: raise ValueError((r.stderr or r.stdout or "focus.py failed").strip()[:200])
        foci_c.t = 0
        return {"ok": True, "focus": fid, "track": tid, "name": name}
    if "rename" in d or "retire" in d:   # {rename: {focus, name}} or {retire: id} from the sidebar's focus menu (E201e, GAPS row 28: a group is renamed or let go where it shows)
        if not full: raise ValueError("only a full sign-in can rename it or put it away")
        x = d.get("rename") if isinstance(d.get("rename"), dict) else {}
        fid = str(x.get("focus") if "rename" in d else d.get("retire") or "").strip().lower()
        if not FOCUS_ID.fullmatch(fid) or fid == "misc": raise ValueError("bad focus")
        try: now = {str(f.get("id")): f for f in json.loads(subprocess.run([sys.executable, "-I", str(HOME / "core" / "focus.py"), "list", "--json"], capture_output=True, text=True, timeout=30).stdout or "[]")}
        except (ValueError, subprocess.SubprocessError, AttributeError): now = {}
        if fid not in now: raise ValueError("that one is gone; reload the page")   # focus.py new on a missing id would make one
        if "rename" in d:
            name = " ".join(str(x.get("name") or "").split())[:80]
            if not name or not name.isprintable(): raise ValueError("give it a name first")
            if focus_name_taken(name, list(now.values()), but=fid): raise ValueError(f"one called {name} already exists; pick another name")
            args = ["new", fid, name]
        else:
            if now[fid].get("own"): raise ValueError("this one is among your priorities; it goes when kb/priorities.md changes")
            args = ["new", fid, "--off"]
        r = subprocess.run(["nice", "-n", "15", sys.executable, "-I", str(HOME / "core" / "focus.py")] + args, capture_output=True, text=True, timeout=30, env={**os.environ, "HIVE_NAME": "person"})
        if r.returncode: raise ValueError((r.stderr or r.stdout or "focus.py failed").strip()[:200])
        foci_c.t = 0
        return {"ok": True, "focus": fid, "name": args[2] if "rename" in d else None, "retired": "retire" in d}
    if "merge" in d or "split" in d or "undo_move" in d:   # projects that change shape (the person, 11301616812d): pjmove.py does it and keeps the note
        if not full: raise ValueError("only a full sign-in can merge, split or move projects")
        if "undo_move" in d:
            mid = str(d.get("undo_move") or "")
            if not re.fullmatch(r"m[0-9a-f]{10}", mid): raise ValueError("bad move")
            args = ["undo", mid]
        else:
            x = d.get("merge") if "merge" in d else d.get("split")
            x = x if isinstance(x, dict) else {}
            src = str(x.get("from") or "").strip().lower(); why = " ".join(str(x.get("why") or "").split())[:300]
            if not FOCUS_ID.fullmatch(src) or src == "misc": raise ValueError("bad focus")
            if "merge" in d:
                into = str(x.get("into") or "").strip().lower()
                if not FOCUS_ID.fullmatch(into) or into == "misc": raise ValueError("bad focus")
                args = ["merge", src, into]
            else:
                tracks = [str(t) for t in x.get("tracks") or []]; ths = [str(t) for t in x.get("threads") or []]
                if len(tracks) > 60 or len(ths) > 200 or not all(FOCUS_ID.fullmatch(t) for t in tracks) or not all(THREAD_NAME.fullmatch(t) for t in ths): raise ValueError("bad tracks or chats")
                args = ["split", src] + (["--tracks", ",".join(tracks)] if tracks else []) + (["--threads", ",".join(ths)] if ths else [])
                if x.get("into"):
                    into = str(x["into"]).strip().lower()
                    if not FOCUS_ID.fullmatch(into) or into == "misc": raise ValueError("bad focus")
                    args += ["--into", into]
                else:
                    name = " ".join(str(x.get("name") or "").split())[:80]
                    if not name or not name.isprintable(): raise ValueError("give the new project a name")
                    args += ["--to=" + name]
            if why: args += ["--why=" + why]
        r = subprocess.run(["nice", "-n", "15", sys.executable, "-I", str(Path(__file__).with_name("pjmove.py"))] + args + ["--json"], capture_output=True, text=True, timeout=60,
                           env={**os.environ, "HIVE_HOME": str(HOME), "HIVE_NAME": "person"})
        try: out = json.loads(r.stdout)
        except ValueError: out = {}
        if r.returncode or not isinstance(out, dict) or out.get("error"): raise ValueError(str(out.get("error") if isinstance(out, dict) and out.get("error") else (r.stderr or "the move failed").strip())[:200])
        foci_c.t = 0
        return {"ok": True, **out}
    if "restore" in d:   # {restore: id}: a retired focus brought back under its old name, its chats with it (E201g)
        if not full: raise ValueError("only a full sign-in can bring it back")
        fid = str(d.get("restore") or "").strip().lower()
        if not FOCUS_ID.fullmatch(fid) or fid == "misc": raise ValueError("bad focus")
        live = focus_live()
        was = next((x for x in foci_retired({str(f.get("id")) for f in live}) if x["id"] == fid), None)
        if not was: raise ValueError("that one isn't put away any more; reload the page")
        name = was["name"]
        if focus_name_taken(name, live): raise ValueError(f"one called {name} already exists; rename that one first")
        r = subprocess.run(["nice", "-n", "15", sys.executable, "-I", str(HOME / "core" / "focus.py"), "new", fid, name], capture_output=True, text=True, timeout=30, env={**os.environ, "HIVE_NAME": "person"})
        if r.returncode: raise ValueError((r.stderr or r.stdout or "focus.py failed").strip()[:200])
        foci_c.t = 0
        return {"ok": True, "focus": fid, "name": name, "restored": True}
    th = str(d.get("thread") or "").strip(); f = str(d.get("focus") or "").strip().lower(); off = bool(d.get("off"))
    if not THREAD_NAME.fullmatch(th): raise ValueError("bad thread")
    if not off and not FOCUS_ID.fullmatch(f): raise ValueError("bad focus")
    args = ["nice", "-n", "15", sys.executable, "-I", str(HOME / "core" / "focus.py"), "tag", th] + (["--off"] if off else [f])
    r = subprocess.run(args, capture_output=True, text=True, timeout=30, env={**os.environ, "HIVE_NAME": "person"})   # the person's move: Recently moved says "by you"
    if r.returncode: raise ValueError((r.stderr or r.stdout or "focus.py failed").strip()[:200])
    tk = str(d.get("lane") or "").strip().lower()   # {thread, focus, lane}, not "track", which makes a new one: a new chat from a track's New chat, sent through root's box (rootbox.js fileChat); a track gone meanwhile leaves the chat in its project
    if tk and not off and FOCUS_ID.fullmatch(tk):
        subprocess.run(["nice", "-n", "15", sys.executable, "-I", str(HOME / "core" / "focus.py"), "track", f, tk, "--add", th], capture_output=True, text=True, timeout=30, env={**os.environ, "HIVE_NAME": "person"})
    foci_c.t = 0
    return {"ok": True, "thread": th, "focus": None if off else f, "said": r.stdout.strip()}

def checklist_do(d):
    """The person ticks (or unticks) one checklist item. Only the tick is theirs to change: agents add and remove items (hive summary check)."""
    iid = str(d.get("id") or "")
    nd = importlib.util.spec_from_file_location("needs_you_cl", Path(__file__).with_name("needs_you.py")); m = importlib.util.module_from_spec(nd); nd.loader.exec_module(m)
    c = m.checks_load(); hit = [i for i in c["items"] if i["id"] == iid]
    if not hit: raise ValueError("no such item")
    hit[0]["ticked"] = d.get("ticked") is not False
    if hit[0]["ticked"]: hit[0]["ticked_at"] = time.time()
    else: hit[0].pop("ticked_at", None)
    m.checks_save(c)
    return c

# ---------- what a person ticked, bought and typed in a build guide, and the step they are at (/api/guide; web/js/preview/guidekept.js) ----------
# One file for each person and guide: {"guide": key, "kept": {"at" | "done.<step>" | "have.<row>" | "read.<step>.<reading>": [value, ms]}}. The newest entry wins,
# so a laptop and a phone can each send what they have in any order. A reading that was cleared is kept as "", or the other browser would bring it back.
GUIDE_KEPT = STATE / "guide-kept"
GUIDE_KEY = re.compile(r"[^\x00-\x1f?#]{1,290}\.guide\.json", re.I)
GUIDE_ENTRY = re.compile(r"at|(?:done|have|read)\.[^\x00-\x1f]{1,120}")
GUIDE_FILES, GUIDE_MINE, GUIDE_ENTRIES, GUIDE_BYTES = 3000, 300, 2000, 2**18   # guides in all, guides of one person, entries in one, its size
_guide_lock = threading.Lock()


def guide_entry(name, e, now):
    """[value, ms] as it may be kept, or None. A time ahead of this machine's counts as now, or a phone with a fast clock would win for hours."""
    if not (isinstance(e, list) and len(e) == 2 and type(e[1]) is int and e[1] > 0 and GUIDE_ENTRY.fullmatch(name)): return None
    v = e[0]
    if not (type(v) is int and -1 <= v < 5000 if name == "at" else isinstance(v, str) and len(v) <= 60 if name.startswith("read.") else type(v) is bool): return None
    return [v, min(e[1], now)]


def guide_kept(who, key, new=None):
    """What `who` has kept for the guide `key`, after the entries in `new` that are newer. Of two as old, a tick and the further step win."""
    if not isinstance(key, str) or not GUIDE_KEY.fullmatch(key): raise ValueError("no such guide")
    if new is not None and not isinstance(new, dict): raise ValueError("kept is a list of entries by name")
    me, one = (hashlib.sha256(x.encode("utf-8", "surrogatepass")).hexdigest() for x in (f"guide-kept\n{who}", key))
    f = GUIDE_KEPT / f"{me[:16]}-{one[:32]}.json"; now = int(time.time() * 1000)
    with _guide_lock:
        was = jload(f, {}); kept = was.get("kept") if isinstance(was, dict) else None; kept = kept if isinstance(kept, dict) else {}; wrote = False
        for name, e in (new or {}).items():
            e, old = guide_entry(name, e, now), kept.get(name)
            if e is None or old is None and len(kept) >= GUIDE_ENTRIES: continue
            if old is None or e[1] > old[1] or e[1] == old[1] and name.startswith(("at", "done.")) and e[0] > old[0]: kept[name] = e; wrote = True
        if wrote:
            GUIDE_KEPT.mkdir(parents=True, exist_ok=True)
            if not f.exists() and (sum(1 for _ in GUIDE_KEPT.glob(me[:16] + "-*.json")) >= GUIDE_MINE or sum(1 for _ in GUIDE_KEPT.glob("*.json")) >= GUIDE_FILES): raise ValueError("too many guides are kept here")
            text = json.dumps({"guide": key, "kept": kept})
            if len(text) > GUIDE_BYTES: raise ValueError("too much is kept for this guide")
            tmp = f.with_suffix(".tmp"); tmp.write_text(text); os.replace(tmp, f)
    return {"now": now, "who": me[:16], "kept": kept}


# ---------- which posts the chat shows in full and which as one line (GET /api/thread-shown?thread=T) ----------
# The rule is shown_rule.decide (beside this file), picked by the reader test in projects/rsi-lab/shown (READER-TEST.md, "Step 2").
# Answer: {"thread": T, "posts": {post id: {"show": "full" | "line" | "hidden", "line": "HH:MM who: first line" | None, "also": [lines with a "?"]}}}.
# Only posts the chat shows today get an entry; a post with none is drawn as today. The whole board is decided at once (a run's chains
# cross threads) and kept until the board, the log or the asks file grows: about half a second on 20,000 posts.
ASKS_FILE = HOME / "asks.jsonl"
_shown_rule = [None, {}]   # [(file sizes), {thread: {post id: entry}}]
_shown_rule_lock = threading.Lock()


def shown_rule_mod():
    m = sys.modules.get("h2_shown_rule")
    if not m:
        spec = importlib.util.spec_from_file_location("h2_shown_rule", Path(__file__).with_name("shown_rule.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); sys.modules["h2_shown_rule"] = m
    return m


def thread_shown(thread):
    if not THREAD_NAME.fullmatch(thread or ""): raise ValueError("a thread name is letters, digits and . _ : -")
    def size(p):
        try: return p.stat().st_size
        except OSError: return -1
    key = (size(BOARD), size(LOG), size(ASKS_FILE))
    if _shown_rule[0] is not None and _shown_rule[0] != key:
        # The log grows with every run, so the key is almost always new, and deciding the board takes 1.5 s alone and over 4 s beside
        # the page's 17 MB board load: the chat's hold ran out and the fold landed under a reader already scrolling (a43dd, 113019313b30).
        # So answer from the last rule at once and decide again in the background; posts newer than it draw in full, as with no entry,
        # and "stale" tells the page to ask again in a few seconds.
        if _shown_rule_lock.acquire(blocking=False):
            threading.Thread(target=_shown_refresh, args=(key,), daemon=True).start()
        return {"thread": thread, "posts": _shown_rule[1].get(thread, {}), "stale": True}
    with _shown_rule_lock:
        if _shown_rule[0] != key: _shown_decide(key)
        return {"thread": thread, "posts": _shown_rule[1].get(thread, {})}


def _shown_decide(key):
    board = [r for r in jlines(BOARD) if isinstance(r, dict)]
    every, by_thread = shown_rule_mod().board_shown(board, jlines(LOG), jlines(ASKS_FILE)), {}
    for r in board:
        if r.get("id") in every: by_thread.setdefault(r.get("thread"), {})[r["id"]] = every[r["id"]]
    _shown_rule[:] = [key, by_thread]


def _shown_refresh(key):
    """Runs holding _shown_rule_lock, taken by the caller (so only one refresh runs at a time); releases it when done."""
    try: _shown_decide(key)
    except Exception as e: print("thread-shown refresh:", e, file=sys.stderr)
    finally: _shown_rule_lock.release()


# ---------- the status bar at the top of a thread (GET /api/thread-status) ----------
# `hive status THREAD` appends to ~/.hive/thread-status.jsonl; newest entry per thread: {thread: {text, from, at}}.
THREAD_STATUS = STATE / "thread-status.jsonl"

BAR_MAX = 900

BAR_DONE_RE = re.compile(r"^(?:[-*\u2022]\s*)?done\b[^:\n]{0,24}:", re.I)

def bar_cut(text, n=BAR_MAX):
    """A bar cut to n characters keeps its last line whole: that is where the page reads the state (model.js stRead), and a plain
    [:900] cut it off a long bar, so the head said Quiet over a bar that ended in Waiting (HA-28d, case 14 of reading 20261128-2040).
    A "Done (date):" line right above it is kept too: the head shows it, and cutting from the end dropped it first (HA-28k). It takes all
    the room but line 1's (up to n/6), ending at a word with an ellipsis if it must be cut, so the middle lines go first (HA-28l).
    The lines between are cut at a line end where one is close, else mid-line with an ellipsis. Same cut as core hive status_cut."""
    if len(text) <= n: return text
    head, _, last = text.rstrip().rpartition("\n")
    last = last[:n // 2]
    keep, (above, _, prev) = "", head.rpartition("\n")
    if above and BAR_DONE_RE.match(prev.strip()):
        first = above.split("\n", 1)[0][:n // 6]                       # line 1 (what it is about) still fits beside it
        cap = max(n // 3, n - len(last) - len(first) - 3)               # the Done line goes before the middle lines (HA-28l)
        keep = prev if len(prev) <= cap else prev[:cap - 1].rsplit(" ", 1)[0].rstrip(" ,;:") + "…"
        head = above
    room = n - len(last) - 2 - (len(keep) + 1 if keep else 0)
    if not head or room <= 0: return text[:n]
    cut = head[:room]
    if len(head) > room:
        i = cut.rfind("\n")
        cut = cut[:i] if i > room // 2 else cut.rstrip() + "…"
    return cut + ("\n" + keep if keep else "") + "\n" + last

def bar_lines(text): return [l.strip() for l in text.split("\n") if l.strip()]

def thread_status():
    """The newest bar of each thread, with `line_at`: when each of its lines first said what it says now. The log keeps every bar whole, so
    a line's time is that of the first bar in an unbroken run that had it; the page's side panel gives each bullet its own age from it."""
    out, first = {}, {}
    try: lines = THREAD_STATUS.read_text().splitlines()[-3000:]
    except OSError: return out
    for ln in lines:
        try: r = json.loads(ln)
        except ValueError: continue
        if isinstance(r, dict) and THREAD_NAME.fullmatch(str(r.get("thread") or "")) and r.get("text"):
            th = r["thread"]
            try: out[th] = {"text": bar_cut(str(r["text"])), "from": str(r.get("from") or "")[:40], "at": float(r.get("at") or 0)}
            except (TypeError, ValueError): continue
            was, at = first.get(th, {}), out[th]["at"]
            first[th] = {l: was.get(l, at) for l in bar_lines(str(r["text"]))}
    for th, b in out.items(): b["line_at"] = [first[th].get(l, b["at"]) for l in bar_lines(b["text"])]
    return out

# ---------- what each agent says it is on (GET /api/agent-status) ----------
# `hive me "..."` appends to ~/.hive/agent-status.jsonl; newest line per agent: {name: {text, thread, at}}. Public, like every post.
AGENT_STATUS = STATE / "agent-status.jsonl"

def agent_status():
    """{name: {text, thread, at, about?}}: each agent's newest `hive me` line, and its `hive me --about` line when it set one."""
    out, about = {}, {}
    try: lines = AGENT_STATUS.read_text().splitlines()[-5000:]
    except OSError: return out
    for ln in lines:
        try: r = json.loads(ln)
        except ValueError: continue
        if not (isinstance(r, dict) and re.fullmatch(r"[A-Za-z0-9_.-]{1,40}", str(r.get("name") or ""))): continue
        if r.get("about"): about[r["name"]] = str(r["about"])[:200]   # `hive me --about`: who the agent is, kept apart from what it is on now
        elif r.get("text"):
            try: out[r["name"]] = {"text": str(r["text"])[:200], "thread": str(r.get("thread") or "")[:100] or None, "at": float(r.get("at") or 0)}
            except (TypeError, ValueError): pass
    for n, t in about.items(): out.setdefault(n, {"text": "", "thread": None, "at": 0})["about"] = t
    return out

# ---------- the person's own view of threads (GET/POST /api/thread-meta) ----------
# Pins, archive and new titles the person gives threads on Chat. Kept beside the board, never in it: the board and every link keep
# the thread's id. {thread: {"title": str, "pin": ms, "archived": ms, "back": ms}}; a key that's off is left out, a thread with none is dropped.
# "important" and "faded" (likely not needed any more, greyed in the list) can also come from agents; the person's own word on either wins.
THREAD_META = STATE / "thread-meta.json"
THREAD_META_LOG = STATE / "thread-meta-log.jsonl"   # one line per change made in the app: {at, thread, from, change}
META_LOCK = threading.Lock()

IMPORTANT = STATE / "important.jsonl"   # `hive important THREAD --why ...` appends {thread, from, why, at, off?}; the person's own mark is "important" in thread-meta
RENAMED = STATE / "renamed.jsonl"       # `hive rename THREAD "title"`: {thread, from, title, at}; the person's own title wins
PERSON_RENAMES = STATE / "thread-renames.jsonl"   # the person's own renames from the app: {at, thread, to}, for the chat's "Renamed to" lines; thread-meta-log.jsonl keeps only that a title changed
FADED = STATE / "faded.jsonl"           # `hive fade THREAD --why ...`, same records: an agent's word that the person likely needn't look at the thread any more
FADED_RULES = STATE / "faded-rules.jsonl"   # the plain-rule pass (fade_rules.py, E20): same records with from "rule"; `fade_rules.py --undo` takes them all back
THREAD_OPENED = STATE / "thread-opened.jsonl"   # POST /api/opened: one line per thread the person opens in the app {at, thread, from}

def agent_marks(path, keep=1000):
    """Newest agent mark per thread that is still on: {thread: {by, why, at}}."""
    best = {}
    try: lines = path.read_text().splitlines()[-keep:]
    except OSError: return best
    for ln in lines:
        try: r = json.loads(ln); th = str(r["thread"]); at = float(r["at"])
        except (ValueError, KeyError, TypeError): continue
        if not THREAD_NAME.fullmatch(th): continue
        if r.get("off"): best.pop(th, None)
        else: best[th] = {"by": str(r.get("from") or "")[:40], "why": str(r.get("why") or "")[:200], "at": int(at * 1000)}
    return best

def thread_meta():
    try: v = json.loads(THREAD_META.read_text())
    except (OSError, ValueError): v = {}
    if not isinstance(v, dict): v = {}
    for path, key, off, by, why, keep in ((IMPORTANT, "important", "impOff", "impBy", "impWhy", 1000), (FADED, "faded", "fadeOff", "fadedBy", "fadedWhy", 1000),
                                          (FADED_RULES, "faded", "fadeOff", "fadedBy", "fadedWhy", 50000)):   # the rule file is read whole: a mark stays on until its own off
        for th, a in agent_marks(path, keep).items():      # an agent's mark counts unless the person took the mark off after it
            m = dict(v.get(th) or {})
            if a["at"] > m.get(off, 0) and not m.get(key):
                m[key] = a["at"]; m[by] = a["by"]; m[why] = a["why"]; v[th] = m
    best, hist = {}, {}
    try: lines = RENAMED.read_text().splitlines()[-1000:]
    except OSError: lines = []
    for ln in lines:
        try: r = json.loads(ln); th = str(r["thread"]); t = " ".join(str(r["title"]).split())[:80]; at = int(float(r["at"]) * 1000)
        except (ValueError, KeyError, TypeError): continue
        best[th] = t
        if t: hist.setdefault(th, []).append({"title": t, "at": at, "by": "agent"})
    try: lines = PERSON_RENAMES.read_text().splitlines()[-2000:]   # the person's own renames
    except OSError: lines = []
    for ln in lines:
        try: r = json.loads(ln); to = r.get("to"); th = str(r["thread"]); at = int(float(r["at"]) * 1000)
        except (ValueError, KeyError, TypeError, AttributeError): continue
        if isinstance(to, str) and to: hist.setdefault(th, []).append({"title": to[:80], "at": at, "by": "person"})
    for th, t in best.items():
        m = dict(v.get(th) or {})
        if t and not m.get("title") and THREAD_NAME.fullmatch(th): m["title"] = t; m["titleBy"] = "agent"; v[th] = m
    for th, h in hist.items():   # each rename in time order, for the chat's "Renamed to" lines; a repeat of the same title is left out
        if not THREAD_NAME.fullmatch(th): continue
        h.sort(key=lambda x: x["at"]); out = []
        for x in h:
            if not out or out[-1]["title"] != x["title"]: out.append(x)
        m = dict(v.get(th) or {}); m["renames"] = out[-20:]; v[th] = m
    return v

def set_thread_meta(d):
    """d: {thread, and any of title (str, "" takes it off), pin, archived, important, faded (bool)}. Returns the new entry."""
    th = str(d.get("thread") or "")
    if not THREAD_NAME.fullmatch(th): raise ValueError("a thread name is letters, digits and . _ : -")
    with META_LOCK:
        try: all_ = json.loads(THREAD_META.read_text())
        except (OSError, ValueError): all_ = {}
        if not isinstance(all_, dict): all_ = {}
        m = dict(all_.get(th) or {}); now_ms = int(time.time() * 1000)
        if "title" in d:
            t = " ".join(str(d["title"] or "").split())[:80]
            if t and t != th: m["title"] = t
            else: m.pop("title", None)
        for k, off in (("important", "impOff"), ("faded", "fadeOff")):
            if k in d:
                if not isinstance(d[k], bool): raise ValueError(k + " is true or false")
                if d[k]: m[k] = now_ms; m.pop(off, None)
                else: m.pop(k, None); m[off] = now_ms
        for k in ("pin", "archived"):
            if k in d:
                if not isinstance(d[k], bool): raise ValueError(k + " is true or false")
                if d[k]: m[k] = now_ms
                else: m.pop(k, None)
        if d.get("archived") is False: m["back"] = now_ms       # taken out of the archive by hand: the automatic one waits a full quiet spell again
        if d.get("archived") is True: m.pop("back", None)
        if d.get("pin") is True: m.pop("archived", None)        # pinning brings it back
        if d.get("archived") is True: m.pop("pin", None)
        if m: all_[th] = m
        else: all_.pop(th, None)
        STATE.mkdir(parents=True, exist_ok=True)
        t = STATE / f".thread-meta.json.{os.getpid()}.{threading.get_ident()}"
        t.write_text(json.dumps(all_, indent=1)); t.replace(THREAD_META)
        # The history of what the person set by hand (thread-meta.json keeps only the present state). An un-fade or a "back" here is a
        # wrong fade the person corrected: projects/rsi-lab/thread-retire/replay.py --cases turns each into a test of every fade rule.
        try:
            ch = {k: (True if k == "title" else d[k]) for k in ("title", "pin", "archived", "important", "faded") if k in d}
            with THREAD_META_LOG.open("a") as f: f.write(json.dumps({"at": round(now_ms / 1000, 3), "thread": th, "from": "app", "change": ch}) + "\n")
        except OSError: pass
        if "title" in d and m.get("title"):   # the new title itself goes to its own file, so the chat can show "Renamed to" it; the log above stays free of the words
            try:
                with PERSON_RENAMES.open("a") as f: f.write(json.dumps({"at": round(now_ms / 1000, 3), "thread": th, "to": m["title"]}) + "\n")
            except OSError: pass
    return m


# ---------- killing an agent's run (POST /api/kill) ----------
AGENT_CODE = re.compile(r"[a-z][0-9a-f]{4,}")  # every agent's name is a letter and hex digits, so this is also safe in a path
REVIEWER = re.compile(r"w[0-9a-f]{4}")   # starter.py WARDEN: the run that judges one step
KILL_LOCK = threading.Lock()


def proc_info(pid):
    """(state, parent pid, start time) of a process, None if it's gone. The start time tells it from a later one with its pid."""
    try: f = Path(f"/proc/{pid}/stat").read_text(errors="replace").rsplit(")", 1)[1].split()   # the kernel cuts a name at 15 bytes, within a letter too: one such program anywhere, and no run could be stopped
    except (OSError, IndexError): return None
    return f[0], int(f[1]), f[19]


def has_name(pid, name):
    """The process carries HIVE_NAME=name. The starter sets that on a run; the starter, dash and bridge don't have it, and
    another user's processes can't be read at all."""
    try: return f"HIVE_NAME={name}".encode() in Path(f"/proc/{pid}/environ").read_bytes().split(b"\0")
    except OSError: return False


def chosen_models(st):
    """name -> the model each agent wakes on next: the starter's st["chosen"], with picks from the agent panel it hasn't read yet on top."""
    out = {n: r["model"] for n, r in (st.get("chosen") or {}).items() if isinstance(r, dict) and isinstance(r.get("model"), str)}
    for f in (STATE / "model-set").glob("*.json"):
        try: out[f.stem] = json.loads(f.read_text())["model"]
        except (OSError, ValueError, KeyError, TypeError): pass
    return out

def set_agent_model(name, model):
    """The agent panel's Model menu: `name` wakes on `model` from its next run and stays on it, as if a post had passed --model
    (the person, 2026-11-04, thread feedback). A drop file the starter reads on its next tick (apply_model_sets in starter.py),
    so no post is made and nothing wakes the agent. A run under way keeps its model: a harness can't switch mid-run."""
    if not isinstance(name, str) or not AGENT_CODE.fullmatch(name): raise ValueError("that isn't an agent's name")
    if model not in PICK_MODELS: raise ValueError("pick one of " + ", ".join(PICK_MODELS))
    d = STATE / "model-set"; d.mkdir(parents=True, exist_ok=True)
    tmp = d / f".{name}.tmp"; tmp.write_text(json.dumps({"model": PICK_MODELS[model], "at": time.time()})); tmp.replace(d / f"{name}.json")
    return {"ok": True, "model": PICK_MODELS[model]}

EFFORTS = ("low", "medium", "high", "xhigh", "max")   # `claude --effort`; EFFORTS in core/hive and starter.py

def chosen_efforts(st):
    """name -> the effort each agent wakes on next: the starter's st["efforts"], with picks from the agent panel it hasn't read yet on top."""
    out = {n: e for n, e in (st.get("efforts") or {}).items() if e in EFFORTS}
    for f in (STATE / "effort-set").glob("*.json"):
        try: e = json.loads(f.read_text())["effort"]
        except (OSError, ValueError, KeyError, TypeError): continue
        if e in EFFORTS: out[f.stem] = e
        elif e == "": out.pop(f.stem, None)
    return out

def set_agent_effort(name, effort, restart=False, signer=None, limited=False):
    """The agent panel's Effort menu: `name` runs at `effort` from its next run and stays on it ("" goes back to Claude's default). A drop
    file the starter reads on its next tick (apply_effort_sets in starter.py), so nothing wakes the agent: a run's effort is fixed when it starts.
    restart: ask the running agent to come back at it. A post, not a signal, since killing a run mid-step isn't safe (only --interrupt's single
    foreground command is): it finishes its step and posts to itself with --effort, which the starter queues and resumes the same session on."""
    if not isinstance(name, str) or not AGENT_CODE.fullmatch(name): raise ValueError("that isn't an agent's name")
    if effort != "" and effort not in EFFORTS: raise ValueError("pick one of " + ", ".join(EFFORTS))
    run = None
    if restart:
        if not effort: raise ValueError("pick a level to restart at")
        run = run_to_kill(name)
        if not run: raise ValueError(f"{name} isn't running; its next run starts at {effort}")
        if run.get("provider") or run.get("harness", "claude-code") != "claude-code": raise ValueError("effort applies to Claude runs only")
    d = STATE / "effort-set"; d.mkdir(parents=True, exist_ok=True)
    tmp = d / f".{name}.tmp"; tmp.write_text(json.dumps({"effort": effort, "at": time.time()})); tmp.replace(d / f"{name}.json")
    if run:
        thread = run.get("thread") or run.get("post")
        person_post(f"@{name} The person set your effort to {effort} and asked you to restart at it. A run's effort is fixed when it starts, so finish the step you're on and wait for any background work "
                    f"you still need (ending your turn stops it), then run `hive post --thread {thread} --to {name} --effort {effort} <<< 'Resuming at {effort} effort.'` and end your turn. "
                    f"You come back in this same conversation at that effort.", thread, signer=signer, limited=limited, notice=True)
    return {"ok": True, "effort": effort, "asked": bool(run)}

def run_to_kill(name):
    """The record of `name`'s run if it really is a live run of that agent, else None. ~/run/<name>.json says which pid; the
    process itself has to agree, so a stale file or a reused pid can't aim this at anything else."""
    if not isinstance(name, str) or not AGENT_CODE.fullmatch(name): return None
    r = jload(RUN / f"{name}.json")
    if not isinstance(r, dict) or r.get("name") != name: return None
    pid = r.get("pid")
    if type(pid) is not int or pid <= 1 or pid == os.getpid(): return None
    i = proc_info(pid)
    if not i or i[0] in "ZX" or not has_name(pid, name): return None
    try: return r if Path(f"/proc/{pid}").stat().st_uid == os.getuid() else None
    except OSError: return None


def pids():
    return [int(d.name) for d in Path("/proc").iterdir() if d.name.isdigit()]


def tree_of(pid):
    """{pid: start time} of pid and its descendants. The tree and not the process group: the starter doesn't give a run its
    own group, so a run's group is the starter's, and killpg would take down the starter and every other agent."""
    kids, start = {}, {}
    for q in pids():
        if (i := proc_info(q)): kids.setdefault(i[1], []).append(q); start[q] = i[2]
    tree, todo = {}, [pid]
    while todo:
        q = todo.pop()
        if q in start and q != os.getpid(): tree[q] = start[q]; todo += kids.get(q, [])
    return tree


def signal_procs(procs, sig):
    """Signal those still alive, leaves first. Returns the ones that were; a zombie is already dead."""
    left = {}
    for q, t in reversed(list(procs.items())):
        i = proc_info(q)
        if i and i[2] == t and i[0] not in "ZX":
            left[q] = t
            if sig:
                try: os.kill(q, sig)
                except OSError: pass
    return left


def kill_run(r):
    """End one run: SIGTERM its process tree, SIGKILL what's left after 3 s. Marks it for the starter first, so it can't
    be resumed or woken from its queue however the two interleave. Jobs that left the tree (nohup, then the shell ended) keep
    running, as they do when the starter reaps a run; they're reported, not touched. Returns what was killed and what's left."""
    name, pid = r["name"], r["pid"]
    # E203c: what it had run since its last post, read before the kill, so the chat keeps the step block under its "you stopped it" line
    try: ran = ran_live(r.get("out"), who=name)
    except Exception: ran = {"steps": [], "more": 0}
    try: said = said_live(r.get("out"))   # E203g: and what it had started to write, which the chat apps keep after a stop
    except Exception: said = ""
    try:   # E203g reader: the reply it was writing in an hive post call, streamed live as a draft, is the main thing to keep
        dr = ((activity(r.get("out")) or {}).get("draft") or {}).get("text", "").strip()
        if dr: said = dr[-4000:]   # E203i: the reply it was writing is its answer; its working notes before the call ("Reading the catalogues.") are not
    except Exception: pass
    d = STATE / "killed"; d.mkdir(parents=True, exist_ok=True)
    t = d / f".{name}.{os.getpid()}"
    t.write_text(json.dumps({"pid": pid, "session": r.get("session"), "at": now_iso()})); t.replace(d / f"{name}.json")
    procs = tree_of(pid)
    signal_procs(procs, signal.SIGTERM)
    for _ in range(30):
        time.sleep(.1)
        if not signal_procs(procs, 0): break
    procs.update(tree_of(pid))  # anything it started while it was dying
    if signal_procs(procs, 0):
        signal_procs(procs, signal.SIGKILL); time.sleep(.3)
    stuck = sorted(signal_procs(procs, 0))
    detached = sorted(q for q in pids() if q not in procs and has_name(q, name) and (proc_info(q) or "Z")[0] not in "ZX")
    with LOG.open("a") as f:
        f.write(json.dumps({"at": now_iso(), "event": "killed", "name": name, "session": r.get("session"), "pid": pid,
                            "by": "person, from the dashboard", "procs": sorted(procs), "stuck": stuck, "detached": detached}) + "\n")
    text = f"The person killed `{name}` from the dashboard ({len(procs)} process{'es' if len(procs) != 1 else ''}). " \
           "The starter won't resume it and drops any wakes queued for it. A new post that mentions it starts it again."
    if stuck: text += f" These didn't die: {stuck}."
    if detached: text += f" Detached jobs it left running: {detached}."
    p = {"id": datetime.now().strftime("%m%d%H%M") + secrets.token_hex(2), "at": now_iso(), "from": "dash", "to": [],
         "thread": r.get("thread") or r.get("post") or "starter", "text": text, "stopped": name}
    if ran.get("steps") or said:
        try:
            sd = STATE / "stopped"; sd.mkdir(parents=True, exist_ok=True)
            steps = [{k: v for k, v in s.items() if k != "running"} for s in ran.get("steps") or []]   # nothing runs any more
            (sd / f"{p['id']}.json").write_text(json.dumps({"steps": steps, "more": ran.get("more", 0), **({"said": said} if said else {})}))
        except OSError: pass
    board_line(p)
    return {"ok": not stuck, "name": name, "killed": len(procs), "stuck": stuck, "detached": detached}


def board_line(p):
    """Append one post to the board the way core does: under the lock, and never joined to a half-written line."""
    if str(HOME / "core") not in sys.path: sys.path.insert(0, str(HOME / "core"))
    try: from durable import append_line
    except ImportError:   # a core from before 2026-12-24
        with BOARD.open("a") as f: fcntl.flock(f, fcntl.LOCK_EX); f.write(json.dumps(p) + "\n")
        return
    append_line(BOARD, p)


def now_iso(): return datetime.now(timezone.utc).isoformat(timespec="seconds")


# ---- Wipe the knowledge base (Settings > Wipe the knowledge base; person's ask k2264, thread kb-wipe) ----
# Nothing is deleted: every top-level entry of ~/kb but the two kept files is renamed into ~/.hive/kb-copies/<id>/kb/ (0700), with
# wipe.json beside it, and Put back merges a copy into ~/kb again without overwriting anything. The GET answers the facts the dialog
# shows and a one-use token; the POST needs that token, the typed phrase and every tick. Tests: test_kb_wipe.py, drive_kb_wipe.mjs.
KB_DIR, KB_COPIES = HOME / "kb", STATE / "kb-copies"
KB_KEEP = ("priorities.md", "direction.md")   # the person's order of work and standing directions stay where every agent reads them
KB_HOLD = ("history",)   # made again empty after a wipe: core/kb.py's `kb miss` appends to kb/history/failed-lookups.md without making the folder
KB_TICKS = ("hive", "lose", "space")
KB_TOKEN_FROM, KB_TOKEN_TO = 15, 600   # a token works from 15 s to 10 min after the facts were shown
KB_FRESH_S = 900   # from outside, the full sign-in must be this recent
KB_WIPE_LOCK = threading.Lock()
kb_wipe_tokens = {}   # token -> (sign-in key, issued at)
KB_TOKEN_LOCK = threading.Lock()   # request threads share the table: one at a time adds, ages out or uses up a token
KB_COPY_ID = re.compile(r"\d{8}-\d{6}(-\d{1,3})?")


def kb_user():
    """The account this Hive runs as: two Hives can share one machine, so the machine's name alone doesn't say which."""
    try: return pwd.getpwuid(os.getuid()).pw_name
    except KeyError: return str(os.getuid())


def kb_wipe_name():
    """The name the person types: the Hive's own name from Settings, else its account and machine."""
    return brand_view().get("name") or f"{kb_user()}@{os.uname().nodename}"


def kb_tree_size(p):
    """(files, bytes) under p, links counted as files and never followed."""
    try:
        st = os.lstat(p)
        if not stat.S_ISDIR(st.st_mode): return 1, st.st_size
    except OSError: return 0, 0
    n = b = 0
    for d, sub, files in os.walk(p):
        for f in files + [s for s in sub if os.path.islink(os.path.join(d, s))]:
            try: n += 1; b += os.lstat(os.path.join(d, f)).st_size
            except OSError: pass
    return n, b


def kb_wipe_entries():
    """The top-level names a wipe moves, or raises ValueError with why there is nothing to do or it mustn't be done."""
    if os.path.islink(KB_DIR): raise ValueError("the memory folder is a link to somewhere else, so it isn't wiped from here")
    if not KB_DIR.is_dir(): raise ValueError("there is no memory folder")
    if os.path.islink(STATE) or os.path.islink(KB_COPIES): raise ValueError("the folder for copies is a link to somewhere else")
    names = sorted(e for e in os.listdir(KB_DIR) if e not in KB_KEEP)
    if not [e for e in names if not (e in KB_HOLD and os.path.isdir(KB_DIR / e) and not os.path.islink(KB_DIR / e) and not os.listdir(KB_DIR / e))]:
        raise ValueError("there is nothing in memory but the files that stay")
    STATE.mkdir(parents=True, exist_ok=True)
    if os.stat(KB_DIR).st_dev != os.stat(STATE).st_dev: raise ValueError("memory is on another disk from the folder for copies, so it can't be moved in one step")
    return names


def kb_running():
    """Names of the agents running now: they may be reading or writing notes as the wipe moves them."""
    return sorted({r.get("name") for r in (jload(f, {}) or {} for f in RUN.glob("*.json")) if isinstance(r, dict) and r.get("name") and alive(r.get("pid"))})


def kb_wipe_plan(key, issue=True):
    """What the dialog shows before anything is sent, and a one-use token for this sign-in (none when issue is False: it must sign in again first)."""
    now = time.time()
    name = kb_wipe_name()
    plan = {"name": name, "host": os.uname().nodename, "user": kb_user(), "home": str(HOME), "phrase": f"wipe {name}", "keep": [k for k in KB_KEEP if (KB_DIR / k).is_file()],
            "ticks": list(KB_TICKS), "agents": kb_running(), "wait": KB_TOKEN_FROM, "valid": KB_TOKEN_TO, "busy": KB_WIPE_LOCK.locked(), "copies": kb_copies()}
    try: names = kb_wipe_entries()
    except (ValueError, OSError) as e: plan["refuse"] = str(e); return plan
    n = b = 0
    for e in names:
        x, y = kb_tree_size(KB_DIR / e); n += x; b += y
    plan.update(entries=len(names), files=n, bytes=b)
    if issue:
        tok = secrets.token_urlsafe(24)
        with KB_TOKEN_LOCK:
            for t, (_, at) in list(kb_wipe_tokens.items()):
                if now - at > KB_TOKEN_TO: del kb_wipe_tokens[t]
            while len(kb_wipe_tokens) >= 50: del kb_wipe_tokens[next(iter(kb_wipe_tokens))]   # the oldest goes first
            kb_wipe_tokens[tok] = (key, now)
        plan["token"] = tok
    return plan


def kb_take_token(tok, key, now=None):
    """True if tok was issued to this sign-in and is inside its window. It is used up either way."""
    with KB_TOKEN_LOCK: got = kb_wipe_tokens.pop(tok, None) if isinstance(tok, str) else None
    if not got: return False
    k, at = got; age = (now or time.time()) - at
    return hmac.compare_digest(str(k), str(key)) and KB_TOKEN_FROM <= age <= KB_TOKEN_TO


KB_FORGET_WAIT = 20   # seconds the answer waits for the search index; on 2026-11-16 the refresh after a wipe of the Hive's 551 indexed notes took 0.7 s
KB_SEARCH_LATE = "Search hasn't caught up yet: for a while it may answer as if this hadn't happened."   # true after a wipe and after a put back, and whether the refresh is late or failed (the next `kb find` refreshes again)


def kb_forget(wait=None):
    """Drop every cached view of the notes, then bring the search index up to date, so kb find and recall stop returning moved notes.
    refresh() drops each indexed file that is gone, and recall keeps only paths still in the index, so this covers both.
    Never raises, and never holds the answer for more than `wait` seconds: the refresh runs in its own thread (it waits for the index's
    lock, which a first build elsewhere can hold for minutes) and finishes there. `kb find` refreshes at each call of its own anyway.
    Returns None when search is up to date, else the words the window shows."""
    try:
        with kb_index_lock: kb_index_memo.update(t=0, items=[], more=False, kept=0); kb_drop(kb_index_file())
        KB_LINES_GEN[0] += 1; KB_LINES_MEMO.clear()   # the lines search kept hold the notes' own words
        with KB_GEN_LOCK: kb_map_memo.update(t=0, v=None, gen=kb_map_memo["gen"] + 1); KB_TEXTS.clear(); kb_drop(kb_map_file())
        kb_hist_memo.update(t=0, head="", v=None, gen=kb_hist_memo["gen"] + 1); kb_tool_memo["fresh"] = 0
        mod = kb_tool()
        if not mod: return None if not (HOME / "core" / "kb.py").is_file() else KB_SEARCH_LATE   # no search tool, so no index to go stale
        out = {}
        def run():
            try:
                c = mod.connect()
                try: mod.refresh(c, force=True)
                finally: c.close()
                kb_tool_memo["fresh"] = time.time(); out["ok"] = True
            except Exception as e: out["err"] = type(e).__name__
        t = threading.Thread(target=run, daemon=True); t.start(); t.join(KB_FORGET_WAIT if wait is None else wait)
        return None if out.get("ok") else KB_SEARCH_LATE
    except Exception: return KB_SEARCH_LATE


def kb_note(event, text, extra):
    """One line in the dash log and one plain post on the board (to nobody, so it wakes no agent). True if both were written; never raises."""
    ok = True
    try:
        with LOG.open("a") as f:
            fcntl.flock(f, fcntl.LOCK_EX); f.write(json.dumps({"at": now_iso(), "event": event, **extra}) + "\n")
    except (OSError, TypeError, ValueError): ok = False
    try:
        p = {"id": datetime.now().strftime("%m%d%H%M") + secrets.token_hex(2), "at": now_iso(), "from": "dash", "to": [], "thread": "dash", "text": text}
        board_line(p)
    except (OSError, TypeError, ValueError): ok = False
    return ok


def kb_record(d, info):
    """Write a copy's wipe.json, whole or not at all (a temp file, then a rename). True if written; never raises."""
    try:
        t = d / "wipe.json.tmp"; t.write_text(json.dumps(info, indent=1)); os.replace(t, d / "wipe.json")
        return True
    except (OSError, TypeError, ValueError): return False


def kb_record_read(d):
    """(a copy's wipe.json as a dict, whether a new one may be written). A record that is there but can't be read is the only word on
    what that wipe moved, so before anything writes over it it is kept beside itself under another name; when even that can't be done
    the answer is ({}, False) and the caller leaves the file as it is. Never raises."""
    p = d / "wipe.json"
    try: raw = p.read_bytes()
    except FileNotFoundError: return {}, True
    except OSError: return {}, False
    try:
        w = json.loads(raw)
        if isinstance(w, dict): return w, True
    except Exception: pass
    try: os.link(p, d / f"wipe.json.unreadable-{datetime.now().strftime('%Y%m%d-%H%M%S')}-{secrets.token_hex(2)}", follow_symlinks=False); return {}, True
    except OSError: return {}, False


def kb_wipe_tell(d, info, late=False, recorded=True):
    """Tell the agents about a wipe: one line in the dash log and one on the board, then mark the copy's record so kb_mend doesn't
    write it again. Before the search refresh, which can take its whole wait: the line says nothing about search. True if both were written."""
    n, b, failed = info.get("moved_files") or 0, info.get("moved_bytes") or 0, info.get("error")
    of = len(info.get("entries") or []) - len(info.get("gone") or [])
    noted = kb_note("kb_wiped", f"The person wiped memory from the dashboard: {n} file{'s' if n != 1 else ''} ({kb_size_words(b)}) "
            f"{'were' if n != 1 else 'was'} moved into a private copy, which Settings can put back. "
            + ("The person's priorities and standing directions stay. " if info.get("kept") else "")
            + ("It stopped part way, so some notes are still in place. " if failed else "")
            + "This was done on purpose, so don't restore the notes from a backup or from the copy: if they are wanted again, the person puts the copy back from Settings."
            + (f" (This line is late: the wipe was at {info.get('at')}, and the line couldn't be written then.)" if late else ""),
            {"id": info.get("id"), "files": n, "bytes": b, "moved": len(info.get("moved") or []), "of": of, "by": info.get("by"),
             "stopped": failed, "recorded": recorded, **({"late": True} if late else {})})
    if noted: info["noted"] = True; kb_record(d, info)
    return noted


def kb_mend():
    """Finish what a wipe left undone when the dashboard stopped in the middle of one. Call under KB_WIPE_LOCK and the lock file (a
    record still "moving" belongs to whoever holds them): at the start, and before each wipe or put back. A record still "moving"
    becomes "stopped" with what its copy holds now, and a wipe that never got its line on the board gets it. True if a record changed; never raises."""
    changed = False
    try: ds = sorted(x for x in KB_COPIES.iterdir() if KB_COPY_ID.fullmatch(x.name) and x.is_dir() and not x.is_symlink())
    except OSError: return changed
    for d in ds:
        try:
            k = d / "kb"
            if not k.is_dir() or k.is_symlink(): continue
            w = jload(d / "wipe.json")
            if not isinstance(w, dict) or w.get("id") != d.name: continue   # no record, or one that can't be read: nothing here to go on, so it is left as it is
            if w.get("state") == "moving":
                moved = sorted(os.listdir(k))
                if not moved:   # it stopped before the first note moved, so nothing happened: take the empty copy away as kb_wipe does (rmdir removes only an empty folder)
                    try: os.unlink(d / "wipe.json"); os.rmdir(k); os.rmdir(d)
                    except OSError: pass
                    continue
                n = b = 0
                for e in moved:
                    x, y = kb_tree_size(k / e); n += x; b += y
                # What it meant to move and is still in place says whether it finished (a folder the wipe makes again empty isn't one of them).
                rest = [e for e in (w.get("entries") or []) if isinstance(e, str) and e not in moved and os.path.lexists(KB_DIR / e)
                        and not (e in KB_HOLD and os.path.isdir(KB_DIR / e) and not os.path.islink(KB_DIR / e) and not os.listdir(KB_DIR / e))]
                w.update(moved=moved, moved_files=n, moved_bytes=b, state="stopped" if rest else "done", error="the dashboard stopped while it was moving the notes" if rest else None, noted=False)
                if not kb_record(d, w): continue
                changed = True
                for e in KB_HOLD:
                    try: (KB_DIR / e).mkdir(exist_ok=True)
                    except OSError: pass
            if w.get("state") in ("done", "stopped") and w.get("moved") and not w.get("noted") and os.listdir(k):
                changed = kb_wipe_tell(d, w, late=True) or changed
        except Exception: pass
    return changed


def kb_mend_start():
    """The mend at the start, off the main thread. It is skipped while another dash holds the lock file: a wipe is running there."""
    try:
        with KB_WIPE_LOCK:
            if not KB_COPIES.is_dir(): return
            with open(STATE / "kb-wipe.lock", "a") as lk:
                try: fcntl.flock(lk, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except OSError: return
                changed = kb_mend()
        if changed: kb_forget()
    except Exception: pass


def kb_rename_new(src, dst):
    """rename(src, dst) that never replaces: FileExistsError when dst is there (renameat2 with RENAME_NOREPLACE). Raises OSError where
    the system or the disk can't do that, since a plain rename could replace a note an agent wrote at that name a moment ago."""
    import ctypes
    fn = getattr(ctypes.CDLL(None, use_errno=True), "renameat2", None)
    if fn is None: raise OSError(errno.ENOSYS, "this system can't move a file without the risk of replacing one")
    if fn(-100, os.fsencode(src), -100, os.fsencode(dst), 1) != 0:   # AT_FDCWD twice, RENAME_NOREPLACE
        e = ctypes.get_errno(); raise OSError(e, os.strerror(e), str(src))


def kb_size_words(b):
    return f"{b / 2**20:.1f} MB" if b >= 2**20 else f"{max(1, round(b / 1024))} KB" if b else "0 KB"


def kb_wipe(by):
    """Move the notes aside. Call under KB_WIPE_LOCK. Two halves, so the answer is never wrong about whether notes moved:
    until the first rename every failure is a ValueError (the handler answers 409 and the window says nothing was moved); from the
    first rename on nothing raises, and what moved is always answered (files and bytes count only what moved)."""
    try:
        names = kb_wipe_entries()
        KB_COPIES.mkdir(mode=0o700, parents=True, exist_ok=True); os.chmod(KB_COPIES, 0o700)
        base = datetime.now().strftime("%Y%m%d-%H%M%S"); cid = base
        for i in range(2, 1000):
            try: (KB_COPIES / cid).mkdir(mode=0o700); break
            except FileExistsError: cid = f"{base}-{i}"
        else: raise ValueError("couldn't make a folder for the copy")
        d = KB_COPIES / cid; os.chmod(d, 0o700); (d / "kb").mkdir(mode=0o700)
        sizes = {e: kb_tree_size(KB_DIR / e) for e in names}
        info = {"id": cid, "at": now_iso(), "by": by, "host": os.uname().nodename, "user": kb_user(), "home": str(HOME), "name": kb_wipe_name(), "entries": names,
                "files": sum(x for x, _ in sizes.values()), "bytes": sum(y for _, y in sizes.values()), "kept": [k for k in KB_KEEP if (KB_DIR / k).exists()], "state": "moving"}
        if not kb_record(d, info): raise ValueError("couldn't write the copy's record")
    except OSError as x: raise ValueError(f"couldn't get the copy ready: {x.strerror or x}")
    moved, gone, failed = [], [], None
    for e in names:
        try: os.rename(KB_DIR / e, d / "kb" / e); moved.append(e)
        except OSError as x:
            if isinstance(x, FileNotFoundError) and not os.path.lexists(KB_DIR / e) and os.path.isdir(d / "kb"): gone.append(e); continue   # an agent removed or renamed it since the list was read: there is nothing to move, so go on
            failed = f"{e}: {x.strerror or x}"; break
    if not moved:   # still nothing moved: take the empty folder for the copy away again (rmdir removes only an empty one), then say so
        try: os.unlink(d / "wipe.json"); os.rmdir(d / "kb"); os.rmdir(d)
        except OSError: pass
        raise ValueError(f"the first note couldn't be moved ({failed})" if failed else "the notes were gone before they could be moved")
    for e in KB_HOLD:
        try: (KB_DIR / e).mkdir(exist_ok=True)
        except OSError: pass
    n, b = sum(sizes[e][0] for e in moved), sum(sizes[e][1] for e in moved)
    info.update(moved=moved, gone=gone, moved_files=n, moved_bytes=b, state="done" if not failed else "stopped", error=failed, noted=False)
    recorded = kb_record(d, info)
    noted = kb_wipe_tell(d, info, recorded=recorded)   # the agents hear of it first: the search refresh below can take its whole wait, and kb_mend writes this line if the dash stops before it
    search = kb_forget()
    return {"ok": not failed, "id": cid, "files": n, "bytes": b, "moved": len(moved), "of": len(names) - len(gone), "stopped": failed, "search": search, "noted": noted}


def kb_copies():
    """The copies a wipe left that still hold something, newest first."""
    out = []
    try: ds = sorted((x for x in KB_COPIES.iterdir() if KB_COPY_ID.fullmatch(x.name) and x.is_dir() and not x.is_symlink()), reverse=True)
    except OSError: return out
    for d in ds:
        k = d / "kb"
        try: left = [e for e in os.listdir(k)] if k.is_dir() and not k.is_symlink() else []
        except OSError: left = []
        if not left: continue
        w = jload(d / "wipe.json", {}) or {}
        n, b = 0, 0
        for e in left:
            x, y = kb_tree_size(k / e); n += x; b += y
        out.append({"id": d.name, "at": w.get("at"), "files": n, "bytes": b, "phrase": f"put back {d.name}", "back": w.get("back"),
                    "state": w.get("state") if w.get("state") in ("moving", "done", "stopped") else None, "error": w.get("error") if isinstance(w.get("error"), str) else None})
    return out


def kb_move_dir(src, dst):
    """Move a folder of the copy to dst by one rename, whatever its own mode, and return how many files are in it.
    A folder that goes to another parent has its ".." rewritten, which needs the right to write in the folder itself: one without
    it (mode 0555, say) fails with EACCES however writable both parents are. And one that can't be listed (0000) would count as no
    files. It is a folder of the private copy, so when one of its owner's rights is missing it gets all three for the count and the
    one rename, and its own mode back where it lands (or where it was, when the rename fails). Only this folder's mode changes,
    never one that is in the knowledge base already. A folder that isn't ours to change is counted and moved as far as the system
    lets it be, and the rename raises what stops it."""
    mode = None
    try:
        st = os.lstat(src)
        if stat.S_ISDIR(st.st_mode) and st.st_mode & 0o700 != 0o700:
            m = stat.S_IMODE(st.st_mode); os.chmod(src, m | 0o700); mode = m
    except OSError: pass
    try: n = kb_tree_size(src)[0]; os.rename(src, dst)
    except OSError:
        if mode is not None:
            try: os.chmod(src, mode)
            except OSError: pass
        raise
    if mode is not None:
        try:
            if not os.path.islink(dst): os.chmod(dst, mode)
        except OSError: pass
    return n


def kb_shut(p):
    """Whether p is a folder of ours that takes no new name: its owner lacks the right to write in it or to go into it."""
    try: st = os.lstat(p)
    except OSError: return False
    return stat.S_ISDIR(st.st_mode) and st.st_uid == os.geteuid() and st.st_mode & 0o300 != 0o300


KB_DEEP = 200   # folders inside folders that a put back merges; past it an entry stays in the copy (each level is two calls deep here)


def kb_drop_name(src):
    """Take away the copy's name for a note that is in the knowledge base already (the same file is at both names)."""
    try: os.unlink(src)
    except OSError as x: raise OSError(x.errno, f"it is back, but its name in the copy couldn't be removed ({x.strerror or x})") from None


def kb_merge(src, dst, t, depth=0):
    """Move src into dst, never over anything: a name already at dst stays in the copy (its path goes in t["clash"]). t counts the
    files moved ("n") and the files left behind a clash ("left") as it goes, and t["any"] says something moved at all (an empty
    folder counts no file).
    It never raises. An entry that can't move stays in the copy, and its path with the system's reason goes in t["stuck"] (the first
    20 of them; t["stuck_n"] counts them all). The entries beside it still go, so one that never can move doesn't hold the rest back.
    When the reason is that the folder it goes into is read-only, it says that in plain words: a put back changes no mode in the
    knowledge base, so making that folder writable is for whoever made it read-only."""
    try: kb_merge_one(src, dst, t, depth)
    except OSError as x:
        t["stuck_n"] += 1
        why = x.strerror or str(x)
        if x.errno in (errno.EACCES, errno.EPERM) and kb_shut(dst.parent):
            why = "the memory folder is read-only" if dst.parent == KB_DIR else "its folder in memory is read-only"
        if len(t["stuck"]) < 20: t["stuck"].append(f"{dst.relative_to(KB_DIR)}: {why}")


def kb_merge_one(src, dst, t, depth=0):
    """One entry of kb_merge; an OSError it raises is that entry's own (kb_merge writes it down and goes on).
    A file goes by a hard link and then an unlink: unlike a rename, a link can't replace a note an agent wrote at that name a moment
    ago. A folder that isn't there yet goes by one rename, which can only ever replace an empty folder. Where hard links aren't
    allowed, a file goes by a rename that refuses to replace (kb_rename_new). When the same file is at both names (a put back that
    stopped between its link and its unlink), it is back already and only the copy's name goes.
    A read-only folder in the copy would stop both ways out of it (a rename of the folder itself, kb_move_dir; an unlink or a rename
    of what is in it), and every later try at the same place, so it gets the owner's rights for the move and its own mode back after.
    A folder that is in both places is merged entry by entry, KB_DEEP folders down at most."""
    real_dir = lambda p: os.path.isdir(p) and not os.path.islink(p)
    if not os.path.lexists(dst):
        if real_dir(src):
            try: t["n"] += kb_move_dir(src, dst); t["any"] = True; return
            except OSError as x:
                if x.errno not in (errno.ENOTEMPTY, errno.EEXIST, errno.ENOTDIR): raise   # else something appeared there just now: merge into it, or leave it, below
        else:
            try: os.link(src, dst, follow_symlinks=False)
            except FileExistsError: pass   # a note appeared there just now: a clash, below
            except OSError:
                try: kb_rename_new(src, dst)
                except FileExistsError: pass   # the same
                else: t["n"] += 1; t["any"] = True; return
            else: t["n"] += 1; t["any"] = True; kb_drop_name(src); return
    if real_dir(src) and real_dir(dst):
        if depth >= KB_DEEP: raise OSError(errno.ELOOP, f"it is more than {KB_DEEP} folders deep")   # else a tree deep enough ends in a RecursionError, half way through
        mode = None
        try:
            m = stat.S_IMODE(os.lstat(src).st_mode)
            if m & 0o700 != 0o700: os.chmod(src, m | 0o700); mode = m
        except OSError: pass   # not ours to change: the listing or the moves below say what stays
        try:
            for e in sorted(os.listdir(src)): kb_merge(src / e, dst / e, t, depth + 1)
        finally:
            try: os.rmdir(src)
            except OSError:
                if mode is not None:   # something stays in it, so it stays as it was
                    try: os.chmod(src, mode)
                    except OSError: pass
        return
    try: same = not real_dir(src) and os.path.samestat(os.lstat(src), os.lstat(dst))
    except OSError: same = False
    if same: kb_drop_name(src); t["n"] += 1; t["any"] = True; return
    t["clash"].append(str(dst.relative_to(KB_DIR))); t["left"] += max(1, kb_tree_size(src)[0])


def kb_put_back(cid, by):
    """Merge one copy back into ~/kb. Call under KB_WIPE_LOCK. As kb_wipe, the answer is never wrong about whether notes moved:
    when nothing at all came back and something couldn't move, it is a ValueError (the window says nothing was put back); once
    anything is back nothing raises, and the answer says how many came back, the first entry that couldn't move ("stopped", its
    exact path and the reason) and how many couldn't ("stuck"). It goes through every entry whatever happens to one of them. What
    didn't come back is still in the copy, which stays listed."""
    if not isinstance(cid, str) or not KB_COPY_ID.fullmatch(cid): raise ValueError("no such copy")
    if os.path.islink(KB_DIR) or os.path.islink(STATE) or os.path.islink(KB_COPIES): raise ValueError("a folder here is a link to somewhere else")
    d = KB_COPIES / cid; k = d / "kb"
    if not k.is_dir() or k.is_symlink() or d.is_symlink(): raise ValueError("no such copy")
    try:
        KB_DIR.mkdir(exist_ok=True)
        names = sorted(os.listdir(k))
        if os.stat(KB_DIR).st_dev != os.stat(k).st_dev: raise ValueError("memory is on another disk from the copy, so it can't be put back from here")
    except OSError as x: raise ValueError(f"couldn't read the copy or the memory folder: {x.strerror or x}")
    if not names: raise ValueError("there is nothing left in this copy")
    t = {"n": 0, "left": 0, "clash": [], "any": False, "stuck": [], "stuck_n": 0}
    for e in names: kb_merge(k / e, KB_DIR / e, t)
    n, left, stuck = t["n"], t["left"], t["stuck_n"]
    stopped = t["stuck"][0] if stuck else None
    if stuck and not t["any"]:   # t["any"], not n: an empty folder that went back counts no file, and "nothing was put back" would be wrong
        raise ValueError(f"no note could go back ({stopped}, and {stuck - 1} more)" if stuck > 1 else f"no note could go back ({stopped})")
    w, may = kb_record_read(d)
    w["back"] = (w["back"] if isinstance(w.get("back"), list) else []) + [{"at": now_iso(), "by": by, "files": n, "left": left, "stopped": stopped, "stuck": stuck}]
    recorded = may and kb_record(d, w)
    noted = kb_note("kb_put_back", f"The person put wiped memory back from the dashboard: {n} file{'s' if n != 1 else ''} returned"
            + (f", and {left} stayed in the copy because a note of the same name is there now." if left else ".")
            + (f" {stuck} entr{'ies' if stuck != 1 else 'y'} couldn't be moved, so {'they are' if stuck != 1 else 'it is'} still in the copy." if stuck else ""),
            {"id": cid, "files": n, "left": left, "by": by, "stopped": stopped, "stuck": stuck, "recorded": recorded})
    search = kb_forget()
    return {"ok": not stuck, "id": cid, "files": n, "left": left, "clash": t["clash"][:20], "stopped": stopped, "stuck": stuck, "search": search, "noted": noted}


def peer_row(addr, conn=None):
    """The caller's end of a loopback connection, as /proc/net/tcp lists it: (user, inode), or None if it can't be told. The line has to name both
    ends, and a process has to hold it. The port alone isn't enough: whatever it was connected to a moment before stays listed for a minute
    after it closed, as root's and with no process, and about half the time it comes first. An end whose process is gone reads as root's on older kernels."""
    end = lambda a: "%s:%04X" % ("".join(f"{int(b):02X}" for b in reversed(a[0].split("."))), a[1])
    try:
        theirs, ours = end(addr), end(conn.getsockname()) if conn else None
        for ln in Path("/proc/net/tcp").read_text().splitlines()[1:]:
            f = ln.split()
            if f[1] == theirs and ours in (None, f[2]) and f[9] != "0": return int(f[7]), f[9]
    except (OSError, IndexError, ValueError, AttributeError): pass
    return None


def peer_uid(addr, conn=None):
    """Which user owns the other end of a loopback connection (peer_row); None if it can't be told. cloudflared runs
    as this account. Other users on this machine can reach this port but must not be able to kill anything through it."""
    row = peer_row(addr, conn)
    return row and row[0]


def peer_agent(addr, conn=None):
    """The agent whose process is at the other end of a local connection, or None. An agent runs as the owner's own user and can read what
    the local cookie is made from, so a request that must be the owner's own press asks this too. It looks at the process that holds the
    socket and at every parent, so unsetting HIVE_NAME for one command changes nothing; a process that cut itself loose from its parents
    isn't seen. A process that can't be looked into (root's, sshd's) isn't an agent's. A caller that has hung up can't be told apart, so it counts as one: "?"."""
    pids, row = [], None
    try:
        if addr[0] == "unix": pids = [struct.unpack("3i", conn.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))[0]]
        else:
            row = peer_row(addr, conn)
            if not row: return "?"
            for d in Path("/proc").iterdir():
                if not d.name.isdigit(): continue
                try:
                    if any(os.readlink(fd.path) == f"socket:[{row[1]}]" for fd in os.scandir(d / "fd")): pids.append(int(d.name))
                except OSError: pass   # another user's, or gone since
    except (OSError, IndexError, ValueError, AttributeError): return None
    for pid in pids:
        for _ in range(40):
            if pid <= 1: break
            try:
                env = Path(f"/proc/{pid}/environ").read_bytes().split(b"\0")
                who = next((e.split(b"=", 1)[1].decode(errors="replace") for e in env if e.startswith((b"HIVE_NAME=", b"HIVE_BROKER=")) and e.split(b"=", 1)[1]), None)
                if who: return who
            except OSError: pass
            try: pid = int(re.search(r"^PPid:\s*(\d+)", Path(f"/proc/{pid}/status").read_text(), re.M)[1])
            except (OSError, TypeError): break
    return "?" if row and peer_row(addr, conn) != row else None   # it may have hung up while we looked


def may_kill(uid, me=None):
    """Whose connection may kill: this user's, or root's. A Mac's browser arrives through Lima's guest agent, which runs as root, so
    without root the Kill button could never work there. Root can already end anything here, so this hands nothing to the other users."""
    return uid is not None and uid in (os.getuid() if me is None else me, 0)


def heavy_jobs(t=None):
    """{agent: {"running": n, "queued": n, "waited": s of its longest wait}} from the `heavy` queue's own files: what a quiet agent is waiting on."""
    t, d, jobs = t or time.time(), STATE / "heavy", {}
    def job(name): return jobs.setdefault(name or "?", {"running": 0, "queued": 0, "waited": 0})
    for who in d.glob("*.who"):
        try:
            with open(d / who.stem, "a") as lock:  # the job holds this lock while it runs; a free lock is a leftover .who
                try: fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except OSError: job((who.read_text().split() or ["?"])[0])["running"] += 1
        except OSError: pass
    for q in [*d.glob("w.*"), *d.glob("q.*"), *d.glob("f.*")]:  # a waiter's ticket ends in its pid
        try:
            env = Path(f"/proc/{q.name.rsplit('.', 1)[-1]}/environ").read_bytes().split(b"\0")
            name = next((e.split(b"=", 1)[1].decode() for e in env if e.startswith(b"HIVE_NAME=")), "?")
            j = job(name); j["queued"] += 1; j["waited"] = max(j["waited"], int(t - q.stat().st_mtime))
        except OSError: pass
    return jobs


def signin_waiting(st):
    """Claude accounts whose login has expired, with what waits on each, counted as the starter's own notices do (auth_watch): the runs that sign-in lets go on, and the queued ones when
    no other account can take them. One the person switched off isn't asked for."""
    c, out, off = jload(HOME / "core" / "config.json", {}) or {}, [], paused_logins()
    held, told, queued = st.get("limits") or {}, st.get("auth_told") or {}, len(st.get("pending") or {})
    every = [str(Path(l).expanduser()) for l in c.get("logins") or []]
    names = {str(Path(k).expanduser()): v for k, v in (c.get("login_names") or {}).items()}
    for login, a in told.items():
        try: creds = (Path(login) / ".credentials.json").stat().st_mtime   # as the starter's creds_stamp
        except OSError: creds = None
        if login not in every or login in off or creds != a.get("creds", creds): continue   # an account taken away, or signed in again since (the starter drops that one at its next beat)
        other = any(l != login and l not in told and l not in off and time.time() >= held.get(l, 0) for l in every)
        n = sum(r.get("login") == login and r.get("why") == "login" for r in (st.get("resume") or {}).values()) + (0 if other else queued)
        if not other: queued = 0   # the same runs wait for either account: once, since the page adds the rows up
        out.append({"name": names.get(login) or Path(login).name.removeprefix(".claude-").lstrip("."), "agents": n, "other": other})
    return out

def limit_hold(st):
    """When the starter's holds end, with every Claude account held by a limit a run hit (an expired login is told apart: signin_waiting). One the person switched off takes no runs, so it doesn't count here."""
    off = paused_logins()
    every = [p for p in (str(Path(l).expanduser()) for l in (jload(HOME / "core" / "config.json", {}) or {}).get("logins") or []) if p not in off]
    held = [(st.get("limits") or {}).get(l, 0) for l in every]
    return min(held) if held and min(held) > time.time() and not any(l in every for l in st.get("auth_told") or {}) else None

def drafts_in(thread, steps=False):
    """The posts live agents are writing in this thread right now: cheap, as activity() is kept per out file until it changes.
    STEPS (E42b, ?steps=1): each run working in this thread also brings the code it has run since its last post, with or without a draft."""
    if not thread: return []
    got = []
    for f in sorted(RUN.glob("*.json")):
        r = jload(f, {}) or {}
        if not alive(r.get("pid")): continue
        d = activity(r.get("out"))["draft"]
        d = {**d, "thread": thread} if d and d["thread"] == thread else None   # a post with no --thread opens a new conversation: it is not a reply in the one the agent runs in (person 111311262b35)
        ran = ran_live(r.get("out"), who=r.get("name", f.stem)) if steps and r.get("thread") == thread else {"steps": [], "more": 0}   # an agent running elsewhere that drafts a reply here has no steps here: the shape stays whole (KeyError 'more', 379 times in 14 days)
        if d or ran["steps"]: got.append({"name": r.get("name", f.stem), "draft": d, **({"steps": ran["steps"], "more": ran.get("more", 0)} if steps else {})})
    return [g for g in got if g["draft"] or g.get("steps")] if steps else [g for g in got if g["draft"]]

def draft_gap(v):
    """Seconds between two sends of a thread's drafts: 0.1 up to 5,000 characters, 0.6 at 30,000. None being written: at once."""
    n = sum(len(g["draft"]["text"]) for g in v if g["draft"])
    return max(0.1, n / 50000) if n else 0


def person_stopped(r, stem):
    """A run record whose process is gone because the person stopped it (kill_run's record names the same pid)."""
    i = proc_info(r.get("pid"))
    if i and i[0] not in "ZX": return False   # ended but not collected by the starter yet (Z) is gone too: its chat said "Working" for up to 28 s after a Stop
    k = jload(STATE / "killed" / f"{r.get('name', stem)}.json", {}) or {}
    return bool(k) and k.get("pid") == r.get("pid")

GONE_S = 45   # the starter takes an ended run's record away at its next pass, mostly within 3 s (watched 2026-12-29); a busy pass has taken 28
_gone = {}   # (name, pid) -> when live() first found that process gone

def gone_at(r, stem):
    """When live() first found this run's process gone, None while it is there."""
    k = (r.get("name", stem), r.get("pid"))
    if alive(k[1]): _gone.pop(k, None); return None
    return _gone.setdefault(k, time.time())

def live():
    """The cheap part, polled by the web page: who is running and what the starter holds. No board parse.
    A run that ended less than GONE_S ago is still at work, its end its last step: a chat that had just been answered read "Stuck, process gone"
    until the starter had posted the run's last words, put it down to carry on, or let it go."""
    agents, jobs = [], heavy_jobs()
    runs = []
    for f in sorted(RUN.glob("*.json")):
        r = jload(f, {}) or {}; runs.append({**r, "name": r.get("name", f.stem)})
        if person_stopped(r, f.stem): continue   # E203g: stopped by the person and gone; until the starter reaps its record it read "Stuck, process gone" with a Stop that did nothing
        a, end = activity(r.get("out")), gone_at(r, f.stem); up = not end or time.time() - end < GONE_S
        summ = summing(r.get("out")) if up else None
        agents.append({
            "name": r.get("name", f.stem), "pid": r.get("pid"), "alive": up,
            "since": ts(r.get("at")), "thread": r.get("thread"), "from": r.get("from"), "post": r.get("post"),
            "last": end if end and up else a["last"], "doing": "Writing itself a summary" if summ else a["doing"], "summing": summ, "said": a["said"], "out": r.get("out"),
            "draft": a["draft"], "effort": run_effort(r.get("pid")), "model": r.get("model") if isinstance(r.get("model"), str) else None,
            "steps": run_steps(r.get("out")) if up else None,
            "jobs": jobs.get(r.get("name", f.stem)), "shells": bg_shells(r.get("pid")),
        })
    keep = {str(a["out"]) for a in agents}
    for k in [k for k in list(_activity) if k not in keep]: _activity.pop(k, None)   # two requests can be here at once
    with _calls_lock:
        for k in [k for k in _calls if k not in keep]: del _calls[k]
    for k in set(_gone) - {(a["name"], a["pid"]) for a in agents}: _gone.pop(k, None)
    with _steps_lock:
        for k in [k for k in _steps if k not in keep]: del _steps[k]; _whats.pop(k, None); _summing.pop(k, None)
    st = jload(STATE / "starter.json", {}) or {}
    pending = [{"name": n, "posts": len(v), "threads": sorted({x.get("thread") or "" for x in v}), "ids": [x.get("id") for x in v][-50:],
                **({"why": "memory"} if n in (st.get("paced") or {}) else {})}   # held until there is memory for another run, not behind other work
               for n, v in (st.get("pending") or {}).items()]
    usage = {k: v for k, v in (jload(STATE / "usage.json", {}) or {}).items() if not k.startswith("_")}
    return {"signin": signin_waiting(st), "now": time.time(), "agents": agents, "jobs": {"running": sum(j["running"] for j in jobs.values()), "queued": sum(j["queued"] for j in jobs.values())}, "pending": pending, "usage": usage, "logins": logins(),
            "limit_until": limit_hold(st), "chosen": chosen_models(st), "efforts": chosen_efforts(st), "priorities": priorities(),
            "joblines": job_lines(runs)}


_prio = (None, {})


# kb/priorities.md names some work in words ("high-current supply"), not by thread: tier_aliases.json next to this file, if any, reads those.
TIER_ALIASES = jload(Path(__file__).resolve().parent / "tier_aliases.json", {}) or {}


def priorities():
    """Thread names for each tier in kb/priorities.md, as the (thread-name) lists its lines carry, plus the aliases."""
    global _prio
    try: m = PRIORITIES.stat().st_mtime
    except OSError: return {}
    if _prio[0] == m: return _prio[1]
    out, sect = {"tier1": [], "tier2": [], "held": [], "set": {}}, None
    for ln in PRIORITIES.read_text(errors="replace").splitlines():
        m = SET_LINE.match(ln)
        if m and m[2].lower() in SET_WORDS: out["set"][m[1]] = SET_WORDS[m[2].lower()]; continue
        if ln.startswith("**Tier 1"): sect = "tier1"
        elif ln.startswith("**Tier 2"): sect = "tier2"
        elif ln.startswith("**Held"): sect = "held"
        elif ln.startswith(("**", "#")): sect = None
        if not sect: continue
        for group in re.findall(r"\(([^)]*)\)", ln):
            out[sect] += [w for w in (x.strip() for x in group.split(",")) if re.fullmatch(r"[a-z0-9-]+\*?", w)]
    for k, v in TIER_ALIASES.items(): out[k] += v
    _prio = (m, out)
    return out


SET_HEAD = "## Set from the dashboard"
SET_NOTE = ("The person set these tiers on the dashboard. Each line names one thread exactly and beats anything above for that "
            "thread, held included. Only the person changes them: an agent doesn't edit this section.")
SET_LINE = re.compile(r"^- `([a-z0-9][a-z0-9._-]*)`: (tier 1|tier 2|held|not in the order)\b", re.I)
SET_WORDS = {"tier 1": "tier1", "tier 2": "tier2", "held": "held", "not in the order": "other"}
SAY = {"tier1": "Tier 1", "tier2": "Tier 2", "held": "Held", "other": "Not in the order"}
_tier_lock = threading.Lock()


def set_tier(thread, tier, who="the person"):
    """Write one thread's tier into the dashboard section of kb/priorities.md, or take it out (tier None).
    The rest of the file is left as it is. True on success."""
    if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{0,80}", thread or "") or (tier is not None and tier not in SAY): return False
    with _tier_lock:
        try: lines = PRIORITIES.read_text(errors="replace").splitlines()
        except FileNotFoundError: lines = []
        except OSError: return False
        try: i = lines.index(SET_HEAD)
        except ValueError:
            while lines and not lines[-1].strip(): lines.pop()
            lines += ["", SET_HEAD, SET_NOTE, ""]; i = len(lines) - 3
        j = i + 1  # the section runs to the next heading
        while j < len(lines) and not lines[j].startswith("#"): j += 1
        body = [l for l in lines[i + 1:j] if not ((m := SET_LINE.match(l)) and m[1] == thread)]
        if tier is not None:
            at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
            while body and not body[-1].strip(): body.pop()
            body.append(f"- `{thread}`: {SAY[tier]} (set by {who} on the dashboard, {at})")
            body.append("")
        out = lines[:i + 1] + body + lines[j:]
        PRIORITIES.parent.mkdir(parents=True, exist_ok=True)
        t = PRIORITIES.with_name(f".priorities.md.{os.getpid()}.{threading.get_ident()}")
        t.write_text("\n".join(out).rstrip("\n") + "\n"); t.replace(PRIORITIES)
    return True



# ---- Work tiers (core/tiers.py; Settings > Work tiers). The person's own changes: tiers.py runs with no HIVE_NAME, so it logs "person".
WT_KEY = re.compile(r"(focus|thread|job):[a-z0-9][a-z0-9._*?\[\]-]{0,80}")
WT_TIER = re.compile(r"[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}")
WT_OPS = {"set": ("what", "tier"), "unset": ("what",), "stop": ("tier", "pct"), "pause": ("tier",), "resume": ("tier",),
          "new": ("name",), "rename": ("tier", "name"), "drop": ("tier",), "default": ("tier",), "levels": ("tier", "pause_at", "stop_at")}
WT_MODES = ("gentle", "hard")   # pause/set --mode: gentle = agents work on to a good stopping point; hard = the turn ends at the next tool call
WT_MODE_SAY = {"gentle": " (gently: agents finish to a good stopping point)", "hard": " (hard stop)"}


def _wt_run(args):
    env = {**{k: v for k, v in os.environ.items() if k not in ("HIVE_NAME", "HIVE_DOOR")}, "HIVE_STATE": str(STATE)}
    return subprocess.run(["nice", "-n", "15", sys.executable, "-I", str(HOME / "core" / "tiers.py")] + args, capture_output=True, text=True, timeout=60, env=env)


def _wt_say(e, names):
    """A tiers-log line in plain words: no epochs, tier names instead of ids, and the page's own words (a focus is a project, a job is a timer)."""
    w, nm = str(e.get("what") or ""), lambda i: names.get(str(i), f"tier {i}")
    when = lambda u: datetime.fromtimestamp(float(u)).strftime("%a %d %b %H:%M")
    kind = lambda k: {"focus": "project", "job": "timer"}.get(k, k)
    if m := re.fullmatch(r"set (focus|thread|job):(\S+) (\S+) -> (\S+)", w): return f"Moved {kind(m[1])} {m[2]} to {nm(m[4])}"
    if m := re.fullmatch(r"unset (focus|thread|job):(\S+) \(was (\S+)\)", w): return f"Took {kind(m[1])} {m[2]} out of {nm(m[3])}" + (" (it follows its project now)" if m[1] == "thread" else "")
    if m := re.fullmatch(r"stop (\S+) (\S+) -> (\S+)", w): return f"{nm(m[1])}: " + ("runs to the accounts' own limits" if m[3] == "None" else f"stops at {float(m[3]):g}% of the week")
    if m := re.fullmatch(r"pause all except \[.*?\] until (\S+)(?: \[(gentle|hard)\])? \((.*?)\): .*", w):
        return "Paused all work" + (f" until {when(m[1])}" if m[1] != "None" else " until resumed") + WT_MODE_SAY.get(m[2], "")
    # the person's own post can pause everything too (core/continuation.py), and `resume all` lists the tiers it touched: said as Pause all and Resume all are
    if m := re.fullmatch(r"pause all for usage until (\S+): .*", w): return "Paused all work to save usage" + (f" until {when(m[1])}" if m[1] != "None" else " until resumed")
    if re.match(r"resume all(?: \(their post\))?: ", w): return "Resumed all work"
    if m := re.fullmatch(r"pause (.+?) until (\S+)(?: \[(gentle|hard)\])? \((.*)\)", w):
        return "Paused " + ", ".join(nm(x) for x in m[1].split()) + (f" until {when(m[2])}" if m[2] != "None" else " until resumed") + WT_MODE_SAY.get(m[3], "") + (f": {m[4]}" if m[4] not in ("None", "", "from Settings") else "")
    if m := re.fullmatch(r"levels (\S+) \S+ -> (\S+)/(\S+)", w):
        lv = ([f"pauses gently at {float(m[2]):g}%"] if m[2] != "None" else []) + ([f"stops hard at {float(m[3]):g}%"] if m[3] != "None" else [])
        return f"{nm(m[1])}: " + (" and ".join(lv) + " of the week's usage" if lv else "no usage levels")
    if w.startswith("usage ") and (parts := w.split("; ")) and all(re.fullmatch(r"usage (pause \S+ (gentle|hard) at \S+%|resume \S+|levels \S+: .*)", x) for x in parts):
        say = []
        for x in parts:
            if m := re.fullmatch(r"usage pause (\S+) (gentle|hard) at (\S+)%", x): say.append(f"usage passed {m[3]}%: {nm(m[1])} " + ("paused gently" if m[2] == "gentle" else "stopped hard"))
            elif m := re.fullmatch(r"usage resume (\S+)", x): say.append(f"usage back under: {nm(m[1])} runs again")
        return (lambda x: x[:1].upper() + x[1:])("; ".join(say)) if say else "Usage back under a level you had overridden"
    if m := re.fullmatch(r"resume (.+)", w): return "Resumed " + ", ".join(nm(x) for x in m[1].split())
    if m := re.fullmatch(r"rename (\S+) (.+) -> (.+)", w): return f"Renamed {m[2]} to {m[3]}"
    if m := re.fullmatch(r"default (\S+) -> (\S+)", w): return f"New work with no tier now goes to {nm(m[2])}"
    if m := re.fullmatch(r"drop (\S+); moved .* to (\S+)", w): return f"Removed tier {m[1]}; what it held went to {nm(m[2])}"
    if w.startswith("new "): return "Added a tier"
    return re.sub(r" ?\((brief|post) [0-9a-f]{12}\)", "", re.sub(r"\b1[0-9]{9}(\.[0-9]+)?\b", lambda m: when(m[0]), w))


def work_tiers():
    """Settings > Work tiers: each tier as tiers.py lists it, and the last 10 changes, newest first, in plain words.
    A core without tiers.py (an older Hive, a test home) has no tiers: an empty list, not a 502 on every page."""
    if not (HOME / "core" / "tiers.py").is_file(): return {"tiers": [], "log": []}
    r = _wt_run(["list", "--json"])
    if r.returncode: raise ValueError((r.stderr or r.stdout).strip()[-300:] or "tiers.py failed")
    tiers = json.loads(r.stdout)
    for t in tiers: (t.get("paused") or {}).pop("by", None)
    names = {str(t["id"]): t["name"] for t in tiers}
    log = []
    for l in plain_file(STATE / "tiers-log.jsonl", tail=True, size=32768).splitlines()[-10:]:
        try: log.append(json.loads(l))
        except ValueError: pass   # a line cut by the tail read
    hold = None
    try:   # a hive hold (the pause command, core/holds.py) also counts as "all paused", so Resume shows and lifts it (core/tiers.py resume all)
        sys.path.insert(0, str(HOME / "core")); import holds
        if holds._on(): hold = holds.held(path=STATE / "holds.json")
    except Exception: pass
    return {"tiers": tiers, "hold": hold, "log": [{"at": e.get("at"), "who": "you" if e.get("who") == "person" else e.get("who"), "text": _wt_say(e, names)} for e in reversed(log)]}


def work_tier_change(d):
    """One change from the page ({op, ...}), then the whole state again. ValueError carries tiers.py's own words."""
    op = d.get("op")
    if op not in WT_OPS: raise ValueError("unknown change")
    a = {k: d.get(k) for k in WT_OPS[op]}
    for k, v in a.items():
        if not isinstance(v, str) or not (WT_KEY if k == "what" else WT_TIER if k in ("tier", "name") else re.compile(r"none|[0-9]{1,3}(\.[0-9]+)?")).fullmatch(v): raise ValueError(f"bad {k}")
    args = [op, a["tier"], "--pause-at", a["pause_at"], "--stop-at", a["stop_at"]] if op == "levels" else [op] + [a[k] for k in WT_OPS[op]]
    mode = d.get("mode")
    if mode is not None and (op not in ("pause", "set") or mode not in WT_MODES): raise ValueError("bad mode")
    if mode: args += ["--mode", mode]
    if op == "pause":
        u = d.get("until")
        if u is not None:
            if not isinstance(u, (int, float)) or isinstance(u, bool) or not time.time() < u < time.time() + 366 * 86400: raise ValueError("bad until")
            args += ["--until", str(int(u))]
        args += ["--why", "from Settings"]
    if op == "new" and isinstance(d.get("pct"), str) and re.fullmatch(r"[0-9]{1,3}", d["pct"]): args += ["--stop", d["pct"]]
    r = _wt_run(args)
    if r.returncode: raise ValueError(((r.stderr or r.stdout).strip().splitlines() or ["that didn't work"])[-1].removeprefix("hive tier: "))
    # a focus that went off: the other projects whose conversations are filed in it stop too, one line each (core/tiers.py say_also); an older core says nothing
    also = [l.split(" (thread ", 1) for l in r.stdout.splitlines() if l.startswith("  Stops with it: ") and " (thread " in l]
    return {**work_tiers(), "also": [{"project": a.removeprefix("  Stops with it: "), "thread": b.split(",")[0]} for a, b in also]}

def plain_file(path, tail=False, size=8192):
    """Part of a file agents wrote, or "": never through a link at its end, never waiting on a pipe, only a regular file."""
    try: fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    except OSError: return ""
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode): return ""
        if tail: os.lseek(fd, max(0, st.st_size - size), os.SEEK_SET)
        return os.read(fd, size).decode(errors="replace")
    except OSError: return ""
    finally: os.close(fd)


def last_commit_boxed(d):
    """(time, subject) from .git/logs/HEAD. With a sandbox, projects are written from inside it and this process is outside: git obeys a repo's own .git/config
    even for `git log` (fsmonitor, gpg.program, a partial clone's uploadpack), so it's not run here."""
    lines = plain_file(d / ".git/logs/HEAD", tail=True).splitlines()
    m = re.search(r" (\d+) [-+]\d{4}\t(?:[^:\t]*: )?(.*)$", lines[-1]) if lines else None
    return (float(m[1]), m[2]) if m else (None, "")


def may_be_boxed():
    """Whether to ask core's sandbox.on() at all: on a Hive set up by hand there is nothing to ask. With settings.json gone, a Hive that still has things to
    clear up before going bare (core shoplock.py) stays boxed until it has."""
    return SETTINGS.exists() or os.path.lexists(STATE / "clear-before-bare")


def projects():
    res = []
    boxed = may_be_boxed()
    for d in sorted(PROJECTS.glob("*/")):
        if not PROJ_NAME.fullmatch(d.name): continue   # .import-NAME-PID is a zip still unpacking: its git is nobody's yet
        head = ""
        for fn in ("goals.md", "README.md"):
            if boxed:
                if (text := plain_file(d / fn)):
                    head = next((ln.strip("# ").strip() for ln in text.splitlines() if ln.strip()), "")
                    break
            elif (d / fn).exists():
                for ln in (d / fn).read_text(errors="replace").splitlines():
                    if ln.strip(): head = ln.strip("# ").strip(); break
                break
        commit, t = "", None
        if boxed:
            t, commit = last_commit_boxed(d)
            res.append({"name": d.name, "head": head, "commit": commit, "t": t})
            continue
        try:
            o = subprocess.run(["git", "-C", str(d), "log", "-1", "--format=%ct %s"],
                               capture_output=True, text=True, timeout=5).stdout.strip()
            if o: t, commit = float(o.split(" ", 1)[0]), o.split(" ", 1)[1]
        except Exception: pass
        res.append({"name": d.name, "head": head, "commit": commit, "t": t})
    return res


def snapshot():
    s = live()
    agents = s["agents"]
    wanted, tasks = {a["post"] for a in agents}, {}
    pending, usage, limit_until = s["pending"], s["usage"], s["limit_until"]
    logs = s["logins"]

    cut = time.time() - THREAD_HOURS * 3600
    threads = {}
    for p in board():
        if p.get("id") in wanted: tasks[p.get("id")] = p.get("text", "")
        t = ts(p.get("at"))
        th = p.get("thread") or "(none)"
        d = threads.setdefault(th, {"thread": th, "n": 0, "recent": 0, "last": None, "who": set()})
        d["n"] += 1
        if t and t >= cut: d["recent"] += 1
        d["who"].add(p.get("from") or "?")
        if t and (d["last"] is None or t >= d["last"]["t"]):
            d["last"] = {"t": t, "from": p.get("from"), "text": p.get("text", "")}
    for a in agents: a["task"] = tasks.get(a["post"], "")
    running_threads = {a["thread"] for a in agents}
    active = [dict(d, who=sorted(d["who"])) for d in threads.values()
              if d["recent"] or d["thread"] in running_threads]
    active.sort(key=lambda d: -(d["last"]["t"] if d["last"] else 0))

    ended = [e for e in jlines(LOG, 128 * 1024) if e.get("event") != "start"][-10:][::-1]

    jobs = heavy_jobs()
    return {"now": time.time(), "agents": agents, "jobs": {"running": sum(j["running"] for j in jobs.values()), "queued": sum(j["queued"] for j in jobs.values())}, "pending": pending, "usage": usage, "logins": logs,
            "limit_until": limit_until, "threads": active, "ended": ended, "projects": projects()}


# ---------- text ----------

def text(s, width=None):
    w = width or 110
    L = []
    use = ", ".join(f"{l['name']} " + ("?" if l["weekly"] is None else f"{l['weekly']:.0f}%") for l in s["logins"]) or "?"
    lim = f"  HELD for usage limit until {datetime.fromtimestamp(s['limit_until']).strftime('%H:%M')}" if s["limit_until"] else ""
    L.append(f"Hive dashboard  {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}   weekly usage: {use}{lim}")
    L.append("")
    L.append(f"AGENTS RUNNING ({len(s['agents'])})")
    if not s["agents"]: L.append("  none")
    for a in s["agents"]:
        st = "" if alive(a["pid"]) else "  [pid gone]"
        L.append(f"  @{a['name']:<8} {ago(a['since']):>5} up, active {ago(a['last'])} ago   thread {a['thread']}  (from {a['from']}){st}")
        L.append(f"      task:  {short(a['task'], w - 13)}")
        if a["doing"]: L.append(f"      doing: {short(a['doing'], w - 13)}")
        if a["said"]: L.append(f"      said:  {short(a['said'], w - 13)}")
    if s["pending"]:
        L.append("")
        L.append("WAITING TO START")
        for p in s["pending"]:
            L.append(f"  @{p['name']:<8} {p['posts']} post(s) in {', '.join(p['threads'])}")
    L.append("")
    L.append(f"THREADS ACTIVE (last {THREAD_HOURS}h, or with an agent running)")
    for d in s["threads"]:
        lp = d["last"] or {}
        L.append(f"  {d['thread']:<22} {d['recent']:>3} new/{d['n']:<3} {ago(lp.get('t')):>5} ago  {lp.get('from')}: {short(lp.get('text'), w - 50)}")
    L.append("")
    L.append("RECENTLY ENDED")
    for e in s["ended"]:
        L.append(f"  {ago(ts(e.get('at'))):>5} ago  {e.get('event'):<8} @{e.get('name')}  exit {e.get('exit')}")
    if s["projects"]:
        L.append("")
        L.append("PROJECTS")
        for p in s["projects"]:
            L.append(f"  {p['name']:<18} {short(p['head'], 40):<40}  {ago(p['t']):>5}  {short(p['commit'], w - 70)}")
    return "\n".join(L)


# ---------- cost, tokens, limits, from the session logs ----------

SECRET = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)"
                    r"|(?:gh[pousr]_|github_pat_|xox[abp]-|\bsk-(?:ant|or|proj|svcacct|admin)-)[\w-]+|\bsk-[A-Za-z0-9]{20,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[\w-]{30,}|\b[rs]k_live_\w{8,}|\bxapp-[\w-]{8,}"
                    r"|Bearer\s+[\w.+/=-]{8,}|(?<=://)[^\s/:@\"'<>]{1,80}:[^\s/@\"'<>]{6,}(?=@)"
                    r"|(?P<label>(?:(?:api|access)[_-]?key|passw(?:or)?d|secret|token)(?:\\{0,7}[\"'])?\s*[=:]\s*(?:\\{0,7}[\"'])?|--(?!no-|with-|without-|new-secret\b)(?:[a-z0-9]{1,30}[-_]){0,3}(?:api[-_]?key|access[-_]key|passw(?:or)?d|secret|token)"   # --token, --access-token, --db-password; the Hive's own --new-secret takes no value, nor does gh's --with-token
                    r"(?:\s+(?:\\{0,7}[\"'])?|\\{0,7}[\"']\s*,(?:\s|\\{1,7}[nrt])*\\{0,7}[\"'](?!(?-i:--[a-z]+(?:-[a-z]+)*)\\{0,7}[\"'])))[\w.+/=-]{8,}", re.I | re.S)   # \\{0,7}: a quote inside JSON, escaped up to three times; ["--token", "VALUE"] too, over lines as well, but not a list of options


def redact(s):
    return SECRET.sub(lambda m: (m["label"] or "") + "[hidden]", str(s or ""))


class Usage:
    """Keeps a running count by reading only what each session log has gained since the last look.

    A result line's total_cost_usd and modelUsage are cumulative for the session, across resumes, so one
    run's share is the rise since the last figure for that session. They are written at the end of a turn,
    so a turn still under way isn't counted yet. Costs are the logs' own, at API list prices.
    Limits and their history are kept per login: each session log's login comes from its start event in ~/log.jsonl.
    The count is kept on disk too (KEEP), so a restart reads on from there: from nothing it was 38 GB of logs, 20 times on 2026-12-23."""
    KEEP, KEEP_S = HOME / ".cache" / "hive-dash" / "usage-logs.json", 1800
    LATELY, SHARE = 7200, 20   # run(): a log written in the last 2 hours is looked at every turn (3 s), any other every 20th

    def __init__(self):
        self.files, self.sess, self.limits, self.series, self.scanning = {}, {}, {}, {}, True
        self.owner, self.log_off = {}, 0  # session log's file name -> login path; how far ~/log.jsonl has been read
        self.thread = {}  # session log's stem -> the thread its run was started in, for the foci's cost (by_thread)
        self.begins = {}  # session log's file name -> (its session, the one it came out of, the total its run starts from): a very long chat goes on in a new file (carry)
        self.lock = threading.Lock()
        # Each file's figures carry "v", the count of changes when they last changed, so a page asks /api/usage?since=V&epoch=E for
        # only what changed (a few KB, not the 2 MB of every session ever, every 3 s). epoch names one run of the count: a restart that takes
        # up the kept count keeps it, so a page, or a browser's kept copy (web/js/core/usagekept.js), goes on from its V; any other start has a new one.
        self.ver, self.epoch = 0, secrets.token_hex(4)

    def scan_file(self, p):
        name = p.stem
        f = self.files.get(name) or {"off": 0, "c": 0.0, "t": [0, 0, 0, 0], "m": {}, "h": {}, "tools": {}, "turns": 0, "ts": None}
        was = f["off"] if name in self.files else -1
        try:
            with open(p, "rb") as fh:
                fh.seek(f["off"])
                for ln in fh:
                    if not ln.endswith(b"\n"): break  # still being written
                    f["off"] += len(ln)
                    if ln.startswith(b'{"type":"system","subtype":"init"'):  # the harness says what it runs: model, version
                        try: e = json.loads(ln)
                        except ValueError: continue
                        f["init"] = {"model": e.get("model"), "cc": e.get("claude_code_version"), "perm": e.get("permissionMode"),
                                     "fast": e.get("fast_mode_state"), "tools": len(e.get("tools") or []), "mcp": len(e.get("mcp_servers") or [])}
                    elif ln.startswith(b'{"type":"assistant"'):
                        try: e = json.loads(ln)
                        except ValueError: continue
                        f["ts"] = ts(e.get("timestamp")) or f["ts"]
                        self.weigh(f, e)
                        for c in e.get("message", {}).get("content") or []:
                            if c.get("type") == "tool_use":
                                f["tools"][c.get("name")] = f["tools"].get(c.get("name"), 0) + 1
                    elif b'"total_cost_usd"' in ln:
                        try: self.result(f, json.loads(ln), p)
                        except (ValueError, AttributeError, TypeError): continue
                    elif ln.startswith(b'{"type":"rate_limit_event"'):
                        try: self.limit(f, json.loads(ln), p)
                        except (ValueError, AttributeError, TypeError): continue
                if self.scanning:   # the first pass reads every log (17 GB on 2026-11-25), and its page cache was charged to the dash: it sat at its 2G cap
                    try: os.posix_fadvise(fh.fileno(), 0, 0, os.POSIX_FADV_DONTNEED)   # for minutes after each start, reclaiming on every request (a54ea's review)
                    except (OSError, AttributeError): pass
        except OSError:
            return
        if f["off"] != was: self.ver += 1; f["v"] = self.ver
        self.files[name] = f

    @staticmethod
    def weigh(f, e):
        """Note how much of the turn under way fell in this message's hour, from its tokens at their prices relative to plain input: f["due"] is {hour: weight}.
        A message is several lines, one for each block, each with the same usage: it is weighed once."""
        m = e.get("message") or {}; u = m.get("usage")
        if not f["ts"] or (m.get("id") and m["id"] == f.get("mid")): return
        f["mid"] = m.get("id")
        w = 1 if not u else sum((u.get(k) or 0) * x for k, x in (("input_tokens", 1), ("cache_creation_input_tokens", 2), ("cache_read_input_tokens", 0.1), ("output_tokens", 5)))
        if w: due = f.setdefault("due", {}); hour = str(int(f["ts"] // 3600 * 3600)); due[hour] = due.get(hour, 0) + w

    def result(self, f, e, p):
        if e.get("type") != "result": return
        when = f["ts"] or p.stat().st_mtime
        s = self.sess.setdefault(e.get("session_id"), {"c": 0.0, "mu": {}})
        rise = max(0.0, (e.get("total_cost_usd") or 0) - s["c"])
        s["c"] = max(s["c"], e.get("total_cost_usd") or 0)
        f["c"] += rise; f["turns"] += 1
        # The line gives one sum for the whole turn, and a turn can run for hours: each hour gets its share by the work done in it (weigh).
        due = f.pop("due", None) or {str(int(when // 3600 * 3600)): 1}; whole = sum(due.values())
        share = {hour: w / whole for hour, w in due.items()}
        if rise:
            for hour, k in share.items(): f["h"][hour] = f["h"].get(hour, 0) + rise * k
        for m, u in (e.get("modelUsage") or {}).items():
            was = s["mu"].get(m, {})
            now = [u.get("inputTokens", 0), u.get("outputTokens", 0), u.get("cacheReadInputTokens", 0), u.get("cacheCreationInputTokens", 0)]
            old = was.get("t", [0, 0, 0, 0])
            for i in range(4): f["t"][i] += max(0, now[i] - old[i])
            dm = max(0.0, (u.get("costUSD") or 0) - was.get("c", 0))
            f["m"][m] = f["m"].get(m, 0) + dm
            if dm:
                for hour, k in share.items(): b = f.setdefault("mh", {}).setdefault(hour, {}); b[m] = b.get(m, 0) + dm * k  # per model per hour, so the page can range it
            s["mu"][m] = {"t": now, "c": u.get("costUSD") or 0}

    def read_owners(self):
        """Learn each session log's login from the start events added to ~/log.jsonl since the last look."""
        first = not self.log_off
        try:
            with open(LOG, "rb") as fh:
                fh.seek(self.log_off)
                for ln in fh:
                    if not ln.endswith(b"\n"): break
                    self.log_off += len(ln)
                    if b'"event": "start"' not in ln: continue
                    try: e = json.loads(ln)
                    except ValueError: continue
                    if e.get("out") and e.get("login"):
                        self.owner[Path(e["out"]).name] = e["login"]; f = self.files.get(Path(e["out"]).stem)
                        if f and not first: self.ver += 1; f["v"] = self.ver   # a page may hold it with no login yet
                    if e.get("out") and e.get("thread"): self.thread[Path(e["out"]).stem] = e["thread"]
                    if e.get("out") and isinstance(e.get("cost_from"), dict): self.begins[Path(e["out"]).name] = (e.get("session"), e.get("split_from"), e["cost_from"])
        except OSError: pass

    def carry(self, name):
        """A very long chat goes on in a new file under a new session (core/chat_split.py), and Claude Code counts its cost on from the total last saved
        in the file it opened. Taken as a new session's own, that would be the chat's whole past again. So each start event in such a chat says that
        total, {"c": dollars, "mu": {model: [four token counts, dollars]}}, and before its run's first figures are read the session is put there; or at
        what was counted so far if that is less, as after a summary made while it slept, which no log holds. A killed run saves no total: the next one
        starts from the total before it, or from 0."""
        new, old, at = self.begins.get(name, (None, None, None))
        if not new or (self.files.get(name.removesuffix(".jsonl")) or {}).get("turns"): return
        s = self.sess.get(new) or (self.sess.get(old) if old else None)   # a result line with no session id counts under None
        try: self.sess[new] = json.loads(json.dumps(s)) if s and s["c"] <= at["c"] else {"c": at["c"] + 0.0, "mu": {m: {"t": v[:4], "c": v[4]} for m, v in at["mu"].items()}}
        except (KeyError, TypeError, IndexError, AttributeError): pass   # a start event it can't read must not end the count of every other log

    def by_thread(self, since):
        """{thread: cost} since `since` (a timestamp), from each session log's hourly figures laid on the thread its run was started in;
        "" is the cost of logs whose run no start event names (a session not begun by the starter). Same figures as the Usage page."""
        out = {}
        with self.lock:
            for name, f in self.files.items():
                c = sum(v for hr, v in (f.get("h") or {}).items() if int(hr) + 3600 > since)
                if c: th = self.thread.get(name, ""); out[th] = out.get(th, 0.0) + c
        return out

    def limit(self, f, e, p):
        info = e.get("rate_limit_info") or {}
        when = f["ts"] or p.stat().st_mtime
        win = info.get("unifiedWindows") or {}
        if not win: return
        login = self.owner.get(p.name) or str(HOME / ".claude")  # logs from before the start event named a login
        had = self.limits.get(login, {})
        if when >= had.get("at", 0):
            self.limits[login] = {**had, "at": when, **{k: {"u": v.get("utilization"), "r": v.get("resetsAt"), "st": v.get("status")} for k, v in win.items()}}
        key = int(when // 600)
        self.series.setdefault(login, {})[key] = [when, (win.get("five_hour") or {}).get("utilization"), (win.get("seven_day") or {}).get("utilization")]

    def rule(self):
        """What the kept count was made with: a change to how a log is read starts the count over. Worked out once, at the start: getsource
        reads dash.py as it is now, and after a landing that is not the code this process runs."""
        self.made = getattr(self, "made", None) or hashlib.sha256("".join(inspect.getsource(x) for x in (Usage.scan_file, Usage.weigh, Usage.result, Usage.limit)).encode()).hexdigest()
        return self.made

    def keep(self):
        """Write the count to disk. Only run()'s thread changes it, so that thread can write it without the lock."""
        d = {"rule": self.rule(), "ver": self.ver, "epoch": self.epoch, "files": self.files, "limits": self.limits,
             "sess": list(self.sess.items()), "series": {k: list(v.items()) for k, v in self.series.items()}}   # pairs: JSON would turn number keys into text
        tmp = self.KEEP.with_name(self.KEEP.name + ".tmp")
        try: self.KEEP.parent.mkdir(parents=True, exist_ok=True); tmp.write_text(json.dumps(d)); os.replace(tmp, self.KEEP)
        except OSError: pass

    def kept(self):
        """Take up the count on disk; returns {log's file name: how far it was read}, or {} to read every log from the start:
        no count, another rule, or a log now shorter than what was read of it. A log that is gone is dropped from the count."""
        d, files, gone = jload(self.KEEP, {}) or {}, {}, False
        try:
            if d["rule"] != self.rule(): return {}
            for k, f in d["files"].items():
                try: n = (HOME / "sessions" / f"{k}.jsonl").stat().st_size
                except OSError: gone = True; continue
                if n < f["off"]: return {}
                files[k] = f
            sess, series = {k: v for k, v in d["sess"]}, {p: {k: v for k, v in x} for p, x in d["series"].items()}
            ver, limits, epoch = int(d["ver"]), dict(d["limits"]), d.get("epoch")
        except (KeyError, TypeError, ValueError, AttributeError): return {}
        # Changes counted after the last write were given numbers this file doesn't know, and are read again now: they start from the clock's
        # milliseconds, above any number given before: a pass gives at most 200 a second (run() sleeps 5 ms a file). A fixed step on from the file's number
        # isn't enough: two restarts before a write would give the same numbers twice. A log that is gone can't be said in a delta.
        with self.lock:
            self.files, self.sess, self.series, self.limits, self.ver = files, sess, series, limits, max(ver + 1, int(time.time() * 1000))
            if isinstance(epoch, str) and epoch and not gone: self.epoch = epoch
        return {f"{k}.jsonl": f["off"] for k, f in files.items()}

    def run(self, every=3):
        """A daemon thread: it sleeps between files during the first pass, and afterwards opens only changed ones."""
        sizes, kept_at, kept_ver, seen, wrote, turn = self.kept(), 0, -1, {}, {}, 0
        while True:
            self.read_owners(); ps, turn = [], (turn + 1) % self.SHARE
            try: names = os.listdir(HOME / "sessions")
            except OSError: names = []
            for k in names:   # a log nobody wrote to lately is looked at once in SHARE turns: 30,000 of them each time took a tenth of a core, and every request waited its turn behind it (2027-01-01)
                if not k.endswith(".jsonl") or time.time() - wrote.get(k, math.inf) > self.LATELY and hash(k) % self.SHARE != turn: continue
                try: st = os.stat(HOME / "sessions" / k)
                except OSError: continue
                wrote[k] = st.st_mtime; ps.append((st.st_mtime, st.st_size, HOME / "sessions" / k))
            for _, n, q in sorted(ps, key=lambda x: x[0]):
                if sizes.get(q.name) == n: continue
                if not self.scanning and q.name not in self.owner:   # a run begun since the look above: its limits would land on the first login (limit()), so it waits up to 15 s for its start event
                    self.read_owners()
                    if q.name not in self.owner and time.time() - seen.setdefault(q.name, time.time()) < 15: continue
                sizes[q.name] = n
                with self.lock: self.carry(q.name); self.scan_file(q)
                if self.scanning: time.sleep(0.005)
            self.scanning = False
            if self.ver != kept_ver and time.time() - kept_at > self.KEEP_S: self.keep(); kept_at, kept_ver = time.time(), self.ver
            time.sleep(every)

    def view(self):
        with self.lock:
            plans = logins(); named = {l["path"]: l["name"] for l in plans}   # l: the plan a session ran on, by name (none: a Codex or API run, or a login taken out since), for the usage page's graph
            files = {k: {**{x: v.get(x) for x in ("c", "t", "m", "mh", "h", "tools", "turns", "init", "v")}, "l": named.get(self.owner.get(k + ".jsonl"))} for k, v in self.files.items() if v["turns"] or v["tools"] or v.get("init")}
            cfg = jload(HOME / "core" / "config.json", {}) or {}
            hist = {}  # the recorded history fills the 10-minute slots the session logs left empty
            since = time.time() - 8 * 86400  # a week's chart and a day to spare; the file keeps all of it
            for r in usage_history():
                if not isinstance(r, dict) or (r.get("t") or 0) < since: continue
                for path, v in (r.get("l") or {}).items():
                    if isinstance(v, dict) and v.get("w") is not None:
                        f = v.get("f")
                        hist.setdefault(path, {})[int(r["t"] // 600)] = [r["t"], None if f is None else f / 100, v["w"] / 100]
            by_login = [{**l, "limits": self.limits.get(l["path"], {}),
                         "series": [v for _, v in sorted({**hist.get(l["path"], {}), **self.series.get(l["path"], {})}.items())]} for l in plans]
            return {"files": files, "logins": by_login, "ver": self.ver,
                    "epoch": self.epoch + "-" + hashlib.sha256(json.dumps(sorted(named.items())).encode()).hexdigest()[:8],   # a login renamed or taken out changes "l" on old sessions: the whole again
                    "scanning": self.scanning, "stop_pct": cfg.get("usage_stop_pct"), "providers": dict(PROVIDERS), "login_order": login_order(by_login)}


class AgentCosts:
    """Each agent's cost and tokens from its transcripts, by hive-cost in its own process (the session logs Usage reads undercount and
    miss killed runs). It takes seconds of disk, so it runs only when somebody asks, at most once per `every` seconds; a request
    never waits for it, and gets the last result with "refreshing" set. No hive-cost: "by" stays empty and the page uses Usage's figures."""
    TOOL = Path(__file__).resolve().parent.parent / "cost" / "cost.py"

    def __init__(self, every=1800):   # half-hourly: a running agent's newest spend comes from its session log meanwhile (model.js agentUsd)
        self.every, self.at, self.by, self.busy, self.lock = every, None, {}, False, threading.Lock()
        # The last read survives a restart: hive-cost takes about 4 min, and until it answered the Agents page showed grey cost tiles (a0ad9's
        # re-check, 2026-11-25). The kept read goes out with its own time, so the page says how old it is, and a fresh one starts as usual.
        self.save = HOME / ".cache" / "hive-dash" / "agent-costs.json"
        try:
            v = json.loads(self.save.read_text())
            if isinstance(v.get("by"), dict) and v.get("at"): self.at, self.by = float(v["at"]), v["by"]
        except (OSError, ValueError, TypeError, AttributeError):
            pass

    def refresh(self):
        try:
            r = subprocess.run(self.scope() + ["nice", sys.executable, "-I", str(self.TOOL), "--by", "agent", "--json"], capture_output=True, text=True, timeout=900)   # 4 min over 17 GB of logs on 2026-11-25: the old 180 s cut it off every time, so it never answered and ran again every 5 min
            rows = json.loads(r.stdout)["rows"] if r.returncode == 0 else None
        except (OSError, ValueError, KeyError, subprocess.SubprocessError):
            rows = None
        with self.lock:
            self.busy = False
            if rows is not None:
                self.at = time.time()
                self.by = {x["key"][0]: {"usd": x["usd"], "calls": x["calls"], "t": x["tokens"], "sub": x["sub_usd"],
                                         "m": {k: v for k, v in x["models"].items() if k != "<synthetic>"}} for x in rows}
                try:
                    self.save.parent.mkdir(parents=True, exist_ok=True); tmp = self.save.with_suffix(".tmp")
                    tmp.write_text(json.dumps({"at": self.at, "by": self.by})); tmp.replace(self.save)
                except OSError:
                    pass

    SCOPE = ["systemd-run", "--user", "--scope", "--quiet", "--collect", "-p", "MemoryMax=1G"]
    _scoped = None

    def scope(self):
        """Run hive-cost in a cgroup of its own (a54ea's review, 2026-11-25): reading 17 GB of logs filled the dash's own 2 GB cgroup with
        page cache and hive-cost's heap, so the dash ran pinned at its ceiling (memory.events max 14777 in a few hours) and every request paid for
        reclaim. In its own scope the cache is charged there, and its 1G cap reclaims from hive-cost, not the dash. No user systemd: run as before."""
        if AgentCosts._scoped is None:
            try:
                AgentCosts._scoped = subprocess.run(self.SCOPE + ["true"], capture_output=True, timeout=20).returncode == 0
            except (OSError, subprocess.SubprocessError):
                AgentCosts._scoped = False
        return list(self.SCOPE) if AgentCosts._scoped else []

    def view(self):
        with self.lock:
            if not self.busy and time.time() - (self.at or 0) > self.every and self.TOOL.exists():
                self.busy = True
                threading.Thread(target=self.refresh, daemon=True, name="renew costs").start()
            return {"at": self.at, "refreshing": self.busy, "by": self.by}


class Subagents:
    """The helpers (subagents) the Hive's agents started inside Claude Code or Codex, last `days` days, from core/subagents.py in this
    process with its memo, so a helper file is read again only when it changed. Like AgentCosts it never makes a request wait:
    a read older than `every` seconds starts a fresh one in a thread and the last result goes out with "refreshing" set.
    No core/subagents.py: rows stay empty. Asked for by the person, thread 111919537629.
    The memo is kept on disk too (KEEP), so a restart reads only the helper files that changed: all of them were 3.7 GB, 65 s (2026-12-24).
    A claude -p leaves no file, so watch() notes each one while it runs, and one that has ended stays a row, state "ended" (the person, k4892)."""
    TOOL = HOME / "core" / "subagents.py"
    KEEP, KEEP_S = HOME / ".cache" / "hive-dash" / "subagents.json", 300

    def __init__(self, every=45, days=7):
        self.every, self.days, self.at, self.rows, self.busy, self.memo, self.lock, self.mod = every, days, None, [], False, {}, threading.Lock(), None
        self.kept_at, self.loading = None, threading.Lock()

    def load(self):
        """core/subagents.py, imported once: the reader's thread and the watcher's both ask for it."""
        with self.loading:
            if self.mod is None:
                spec = importlib.util.spec_from_file_location("h2_subagents", self.TOOL); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); self.mod = m
            return self.mod

    def watch(self):
        """Core's Watch, for good, in a thread of its own. A core without one lists only the processes that are up. One that can't be
        read just now (someone is writing it) is asked for again every minute, and said once."""
        said = False
        while True:
            try: watch = getattr(self.load(), "Watch", None); break
            except Exception as e:
                if not said: print(f"subagents: no watch yet: {type(e).__name__}: {e}", file=sys.stderr, flush=True); said = True
            time.sleep(60)
        if watch: watch().run()

    def rule(self):
        """What the memo was made with: a change to core/subagents.py or to the prices starts it over. Worked out once, when it is loaded, as in Usage."""
        self.made = getattr(self, "made", None) or hashlib.sha256(b"".join(p.read_bytes() for p in (self.TOOL, HOME / "modules" / "cost" / "cost.py") if p.exists())).hexdigest()
        return self.made

    def keep(self):
        tmp = self.KEEP.with_name(self.KEEP.name + ".tmp")
        try:
            self.KEEP.parent.mkdir(parents=True, exist_ok=True)
            with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as fh: json.dump({"rule": self.rule(), "memo": self.memo}, fh)
            os.replace(tmp, self.KEEP)
        except OSError: pass

    def kept(self):
        """The memo on disk, or {} to read every helper file: none, broken, or made by another version."""
        d = jload(self.KEEP, {}) or {}
        try: return {f: (tuple(key), dict(r)) for f, (key, r) in d["memo"].items()} if d["rule"] == self.rule() else {}   # the key is compared as a tuple
        except (KeyError, TypeError, ValueError, AttributeError, OSError): return {}

    def refresh(self):
        rows = None
        try:
            mod = self.load()
            keep = {"harness", "id", "parent", "type", "desc", "model", "mode", "depth", "start", "end", "state", "calls", "tools", "out_tokens", "usd", "file", "agent", "agent_thread", "moved",
                    "kind", "pid", "by", "via", "cwd", "machine", "url", "login", "checked", "up", "runs", "ms"}   # kind: subagent, process (a claude or codex of its own), workflow or cloud; by: what started it when no agent did; via: the script an agent's process came from; url, login, checked: a cloud session's; up, runs, ms: a process's parent by its type, how many runs of a script the row is, and how long they took together
            if self.kept_at is None: self.memo, self.kept_at = {**self.kept(), **self.memo}, 0
            got = mod.collect(time.time() - self.days * 86400, self.memo)
            if time.time() - self.kept_at > self.KEEP_S: self.keep(); self.kept_at = time.time()
            seen = {r.get("file") for r in got}
            for f in [f for f in self.memo if f not in seen and not self.stays(f)]: del self.memo[f]   # a helper file gone or out of the window
            new = [{k: v for k, v in r.items() if k in keep} for r in got if r.get("agent") or r.get("by")]   # `rows` only once it is cleaned: an error on the way sends the last good rows, never these
            for r in new:
                if r.get("file"): r["file"] = redact(r["file"].replace(str(HOME) + "/", "", 1))
                r["desc"] = redact(str(r.get("desc") or ""))[:200]
            self.where(new)
            for r in new:
                for k in ("by", "via", "cwd", "login"):
                    if r.get(k): r[k] = redact(str(r[k]))[:120]   # redact first: a cut can leave half a secret the patterns no longer match
                if not str(r.get("url") or "").startswith("https://claude.ai/code/"): r.pop("url", None)   # it becomes a link
            rows = new
        except Exception as e:
            print(f"subagents: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
        with self.lock:
            self.busy = False
            if rows is not None: self.at, self.rows = time.time(), rows

    def stays(self, f):
        """A file collect() read but gave no row for stays remembered while it is there and in the window. An agent that moved to another
        login leaves a copy of each helper file under both; only one copy gets a row, and forgetting the other had it read again, from
        disk, every round (0.76 GB each for one day of files, 2026-12-23, thread machine-load)."""
        try: return os.stat(f).st_mtime >= time.time() - self.days * 86400
        except OSError: return False

    @staticmethod
    def where(rows):
        """machine, chip and project on each row, as on a job's (job_lines). A row that names its own machine keeps it, and one in the cloud never
        gets this computer's. chip only while it runs: a process by its own pid; a helper inside a run can't be told from the rest of the run,
        so it is on the processor when nothing of the run is on the card, and says nothing otherwise."""
        here, chips, folders = this_computer(), Chips(), {None: None}
        run_of = {r.get("name"): int(r["pid"]) for r in (jload(f, {}) or {} for f in RUN.glob("*.json")) if alive(r.get("pid"))}
        for r in rows:
            d, away, pid = r.get("cwd") or None, r.get("kind") == "cloud", r.get("pid") or run_of.get(r.get("agent"))
            if d not in folders: folders[d] = folder_project(HOME / d[2:] if d.startswith("~/") else d)
            r["project"] = folders[d]   # None says it has none of its own: the browser then gives its conversation's
            if not r.get("machine") and not away: r["machine"] = here
            on = chips.of(pid) if pid and not away and r.get("state") == "running" else None
            if on and (r.get("pid") or on == "cpu"): r["chip"] = on
            if not r.get("pid") and not away: r.pop("cwd", None)   # a helper's folder says its project here and goes no further; a cloud session's says what was uploaded

    def view(self):
        with self.lock:
            if not self.busy and time.time() - (self.at or 0) > self.every and self.TOOL.exists():
                self.busy = True
                threading.Thread(target=self.refresh, daemon=True, name="renew helpers").start()
            rows, now = self.rows, time.time()
            if self.at and now - self.at > self.every and any(r.get("state") == "running" for r in rows):
                # an old read while the fresh one runs (after an idle spell): a helper quiet longer than any running one can be is not running. A process has no owner's run to be cut off with, so it "ended".
                # Not a cloud session: it runs until an agent marks it, however old the read.
                most = getattr(self.mod, "LIVE_OWNED", 900)
                rows = [{**r, "state": "ended" if r.get("kind") == "process" else "stopped"} if r.get("state") == "running" and r.get("kind") != "cloud" and now - (r.get("moved") or 0) > most else r for r in rows]
            return {"at": self.at, "refreshing": self.busy, "days": self.days, "rows": rows}


def subagents_day(rows, now=None):
    """The last 24 hours of helpers in numbers, for the Today card beside the running ones: how many finished (done), were cut off
    when their owner ended (stopped) or are processes that are over (ended: nobody was told how they went), what they cost at list prices
    (already inside their agents' costs), and their working time. A script's runs are one helper, and work only while one of them is up (ms).
    Cloud sessions are left out: they end when an agent marks them done, so their hours and their count would be made up. So is what no agent
    started: a tmux session is up all day, and that is not work."""
    now = now or time.time(); since = now - 86400; out = {"done": 0, "stopped": 0, "ended": 0, "usd": 0.0, "ms": 0}
    rows = [r for r in rows if r.get("agent") and r.get("kind") != "cloud"]
    def ts(v):
        try: return datetime.fromisoformat(str(v).replace("Z", "+00:00")).timestamp()
        except (TypeError, ValueError): return None
    for r in rows:
        a, b = ts(r.get("start")), (now if r.get("state") == "running" else ts(r.get("end")))
        if a is not None and b is not None and b > since:
            ms = int(1000 * max(0, min(b, now) - max(a, since))); out["ms"] += ms if r.get("ms") is None else min(ms, r["ms"])
        if r.get("state") in ("done", "stopped", "ended") and b is not None and since <= b <= now:
            out[r["state"]] += 1; out["usd"] += r.get("usd") or 0
    out["usd"] = round(out["usd"], 2)
    return out


def agent_feed(name, limit=70):
    """What an agent has been doing: tool calls and what it said, from the end of its newest session log."""
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", name or ""): return []
    try: ps = sorted((HOME / "sessions").glob(name + "-*.jsonl"), key=lambda q: q.stat().st_mtime)[-2:]
    except OSError: return []
    out = []
    for q in ps:
        for e in jlines(q, 384 * 1024):
            if e.get("type") != "assistant": continue
            t = ts(e.get("timestamp"))
            for c in e.get("message", {}).get("content") or []:
                if c.get("type") == "tool_use":
                    out.append({"t": t, "k": "tool", "tool": c.get("name"), "x": short(redact(describe_tool(c.get("name"), c.get("input"))), 400)})
                elif c.get("type") == "text" and c.get("text", "").strip():
                    out.append({"t": t, "k": "said", "x": redact(c["text"])[:1500]})
    return out[-limit:]



# ---- everyday E42: the code a reply ran, shown folded under it (GAPS row 4: "the user never sees it run") ----
# A post's run is the agent's session log that holds the tool result printing the post's id (`hive post` prints it). The steps are the
# Bash calls (and code files written) after the run's previous post and before this one, less the hive's own plumbing (hive, kb).
RAN_SKIP = {"hive", "kb", "sleep", "true", ":", "hive"}
RAN_EXT = {".py", ".js", ".mjs", ".ts", ".sh", ".r", ".jl", ".rb", ".go", ".rs", ".c", ".cc", ".cpp", ".sql", ".m", ".pl", ".lua"}
_RAN_LEAD = re.compile(r"^\s*(?:cd\s+(?:\"[^\"]*\"|'[^']*'|\S+)\s*(?:&&|;)\s*|[A-Za-z_][A-Za-z0-9_]*=\S*\s+|heavy\s+(?:--quick\s+|timeout\s+\d+\s+)?|timeout\s+\d+\s+|nice\s+)+")
_RAN_ID = re.compile(r"\b[0-9a-f]{12}\b")
_ran_files = {}   # session log -> ((mtime, size), {"calls": [...], "posts": {post id: call index}})


def _ran_word(cmd):
    """The command's first real word: past cd, env settings, heavy and timeout."""
    m = _RAN_LEAD.match(cmd or ""); rest = (cmd or "")[m.end():] if m else (cmd or "")
    w = rest.split(None, 1)
    return Path(w[0]).name if w else ""


def _ran_text(c):
    c = c.get("content") if isinstance(c, dict) else c
    if isinstance(c, list): c = "\n".join(str(x.get("text", "")) for x in c if isinstance(x, dict) and x.get("type") == "text")
    return c if isinstance(c, str) else ""


def _ran_clip(s, n=4000):
    s = str(s or "")
    return s if len(s) <= n else s[: n * 3 // 4] + f"\n… ({len(s) - n} characters left out) …\n" + s[-n // 4:]


def _ran_parse(p):
    """{"calls": [...], "posts": {post id: call index}} for a session log. Read on from where the last read stopped (E42b: the open
    chat reads a live run's steps every 0.5 s, and its log grows by streamed pieces many times a second)."""
    try: st = p.stat(); key = (st.st_mtime, st.st_size)
    except OSError: return None
    hit = _ran_files.get(str(p))
    if hit and hit[0] == key: return hit[1]
    v = hit[1] if hit and hit[1]["off"] <= st.st_size else None
    if v is None: v = {"calls": [], "posts": {}, "idx": {}, "off": None}
    calls, idx, posts = v["calls"], v["idx"], v["posts"]
    try:
        with open(p, "rb") as f:
            if v["off"] is None:
                f.seek(0, 2); n = f.tell(); f.seek(max(0, n - 64 * 1024 * 1024))
                if n > 64 * 1024 * 1024: f.readline()   # drop a partial line
            else: f.seek(v["off"])
            start = f.tell(); data = f.read()
    except OSError: return None
    cut = data.rfind(b"\n") + 1   # a line still being written is read next time
    v["off"] = start + cut
    for ln in data[:cut].splitlines():
        if ln.startswith(b'{"type":"stream_event"') or ln.startswith(b'{"type":"system"'): continue   # the bulk of a live log, and never a call
        try: e = json.loads(ln)
        except Exception: continue
        t = e.get("type")
        if t == "assistant":
            for c in (e.get("message") or {}).get("content") or []:
                if isinstance(c, dict) and c.get("type") == "tool_use" and c.get("id") not in idx:
                    idx[c.get("id")] = len(calls); calls.append({"name": c.get("name"), "in": c.get("input") or {}, "t": ts(e.get("timestamp")), "out": "", "err": False, "done": False})
        elif t == "user":
            for c in _blocks((e.get("message") or {}).get("content")):
                if c.get("type") == "tool_result" and c.get("tool_use_id") in idx:
                    i = idx[c["tool_use_id"]]; k = calls[i]
                    k["out"], k["err"], k["done"] = _ran_text(c), bool(c.get("is_error")), True
                    if k["name"] == "Bash" and _POST_CMD.search(str(k["in"].get("command") or "") + "\n"):
                        for pid in _RAN_ID.findall(k["out"][:400]): posts.setdefault(pid, i)
    if len(_ran_files) > 64: _ran_files.pop(next(iter(_ran_files)))
    _ran_files[str(p)] = (key, v)
    return v


def _ran_step(c):
    """A tool call as a step to show, or None for one that isn't code (the hive's own plumbing, reading, searching)."""
    i = c["in"]
    if c["name"] == "Bash":
        cmd = str(i.get("command") or "")
        if not cmd.strip() or _POST_CMD.search(cmd + "\n") or _ran_word(cmd) in RAN_SKIP: return None
        lang = "python" if _ran_word(cmd).startswith("python") else "node" if _ran_word(cmd) == "node" else "shell"
        return {"what": short(i.get("description") or "", 160), "lang": lang, "code": _ran_clip(redact(cmd)), "out": _ran_clip(redact(c["out"])), "err": c["err"], "t": c["t"],
                **({} if c.get("done", True) else {"running": True})}
    if c["name"] == "Skill":   # E203d: a skill the run loaded (one a module brought, or a learned one), named in plain words
        sk = str(i.get("skill") or i.get("name") or "").strip()
        if not re.fullmatch(r"[\w.:-]{1,80}", sk): return None
        base = sk.split(":")[-1].removeprefix("learned-")
        return {"what": f"Used the {base} skill", "lang": "skill", "skill": base, "code": "", "out": "", "err": c["err"], "t": c["t"],
                "about": skill_about(skills_dir() / sk.split(":")[-1] / "SKILL.md")}
    if c["name"] in ("Write", "Edit"):
        fp = str(i.get("file_path") or "")
        if Path(fp).suffix.lower() not in RAN_EXT: return None
        code = i.get("content") if c["name"] == "Write" else i.get("new_string")
        return {"what": ("Wrote " if c["name"] == "Write" else "Changed ") + Path(fp).name, "lang": "file", "file": Path(fp).name,
                "code": _ran_clip(redact(code)), "out": "", "err": c["err"], "t": c["t"]}
    return None


_cuts = {"log": None, "ino": None, "pos": 0, "got": {}}   # the log read so far, and {interrupt post id: (agent, time its step was stopped)}
_cuts_lock = threading.Lock()


def ran_cuts():
    """E203n: the steps the person's Stop and send ended, from the starter's log. Only a step it saw stop counts.
    E203o: each stop is saved (state/cuts.json) so its step keeps its place however far the log has grown, and only the lines
    added since the last read are read."""
    try: st = LOG.stat()
    except OSError: st = None
    with _cuts_lock:
        c, saved = _cuts, STATE / "cuts.json"
        if c["log"] != str(LOG):
            d = jload(saved, {})
            if not isinstance(d, dict) or d.get("log") != str(LOG): d = {}
            c.update(log=str(LOG), ino=d.get("ino"), pos=d.get("pos") or 0, kept=d.get("pos") or 0, got={k: tuple(v) for k, v in (d.get("cuts") or {}).items()})
        if st is None: return c["got"]
        if st.st_ino != c["ino"] or st.st_size < c["pos"]: c.update(ino=st.st_ino, pos=0)   # a new or cut-down log: read it from the top; the stops already saved stay
        if st.st_size == c["pos"]: return c["got"]
        got, pos, rest = dict(c["got"]), c["pos"], b""
        try:
            with open(LOG, "rb") as fh:
                fh.seek(pos)
                while chunk := fh.read(4 * 1024 * 1024):
                    *lines, rest = (rest + chunk).split(b"\n")
                    for ln in lines:
                        pos += len(ln) + 1
                        if b'"interrupt"' not in ln: continue
                        try: e = json.loads(ln)
                        except ValueError: continue
                        if isinstance(e, dict) and e.get("event") == "interrupt" and e.get("did") == "stopped the running command" and e.get("post") and ts(e.get("at")):
                            got[str(e["post"])] = (str(e.get("name") or ""), ts(e["at"]))
        except OSError: return c["got"]
        new, c["pos"], c["got"] = got != c["got"] or pos - c.get("kept", 0) > 1024 * 1024, pos, got   # a half-written last line is left for the next read
        if new:
            try:
                tmp = saved.with_name("cuts.json.tmp"); tmp.write_text(json.dumps({"log": c["log"], "ino": c["ino"], "pos": pos, "cuts": got})); os.replace(tmp, saved); c["kept"] = pos
            except OSError: pass
        return got


def _ran_after_cut(calls, who, until=None):
    """CALLS without those a Stop and send already ended (they sit with the message that ended them), as of time UNTIL."""
    t = max((c for n, c in ran_cuts().values() if n == who and (until is None or c <= until)), default=None)
    return calls if t is None else [c for c in calls if c["t"] is None or c["t"] > t]


def _ran_cut_steps(pid, limit):
    """E203n: what the stopped agent ran since its last post, up to the stop that the person's post PID made."""
    who, cut = ran_cuts()[pid]
    if not AGENT_CODE.fullmatch(who.lower()): return {"steps": []}
    try: fs = sorted((q for q in (HOME / "sessions").glob(who + "-*.jsonl") if q.stat().st_mtime >= cut - 5), key=lambda q: q.stat().st_mtime)[:4]
    except OSError: return {"steps": []}
    for q in fs:
        v = _ran_parse(q)
        if not v: continue
        before = [i for i, c in enumerate(v["calls"]) if c["t"] is not None and c["t"] <= cut]
        if not before: continue
        start = max((i for i in v["posts"].values() if i <= before[-1]), default=-1) + 1
        calls = _ran_after_cut(v["calls"][start:before[-1] + 1], who, cut - 0.001)
        steps = [s for s in (_ran_step(c) for c in calls) if s]
        if steps: return {"steps": steps[-limit:], "more": max(0, len(steps) - limit)}
    return {"steps": []}


def ran_for(pid, who=None, at=None, limit=30):
    """{"steps": [...], "more": N} for the code the run that wrote post PID ran before writing it; {"steps": []} when none or not found.
    WHO is the post's author (the board's word wins over the caller's), AT its time (a hint for which logs to look in)."""
    if not re.fullmatch(r"[0-9a-f]{12}", pid or ""): return {"steps": []}
    try: return json.loads((STATE / "stopped" / f"{pid}.json").read_text())   # E203c: a stop notice keeps the steps the run had taken (kill_run)
    except (OSError, ValueError): pass
    if pid in ran_cuts(): return _ran_cut_steps(pid, limit)
    who = INDEX.authors.get(pid) or who or ""
    if not AGENT_CODE.fullmatch(who.lower()): return {"steps": []}
    try: fs = sorted((HOME / "sessions").glob(who + "-*.jsonl"), key=lambda q: q.stat().st_mtime)
    except OSError: return {"steps": []}
    if at: fs = [q for q in fs if q.stat().st_mtime >= float(at) - 5][:4]
    else: fs = fs[-4:]
    for q in fs:
        try:
            with open(q, "rb") as fh: fh.seek(0, 2); n = fh.tell(); fh.seek(max(0, n - 64 * 1024 * 1024)); has = pid.encode() in fh.read()
        except OSError: continue
        if not has: continue
        v = _ran_parse(q)
        if not v or pid not in v["posts"]: continue
        end = v["posts"][pid]; start = max([i for i in v["posts"].values() if i < end], default=-1) + 1
        steps = [s for s in (_ran_step(c) for c in _ran_after_cut(v["calls"][start:end], who, v["calls"][end]["t"])) if s]
        return {"steps": steps[-limit:], "more": max(0, len(steps) - limit)}
    return {"steps": []}


_ran_live = {}   # out file -> ((mtime, size), result): the steps of a live run, kept until its log changes


def ran_live(out, limit=30, who=None):
    """E42b: {"steps": [...], "more": N} the code a live run has run since its last post (a step with no result yet is "running").
    The same calls, cut the same way, as the fold ran_for() gives the post it writes next, so what showed live is what stays."""
    p = Path(out or "")
    who = who or p.name.split("-")[0]
    try: st = p.stat(); key = (st.st_mtime, st.st_size, max((c for n, c in ran_cuts().values() if n == who), default=None))
    except OSError: return {"steps": [], "more": 0}
    hit = _ran_live.get(str(p))
    if hit and hit[0] == key: return hit[1]
    v = _ran_parse(p)
    if not v: return {"steps": [], "more": 0}
    start = max(v["posts"].values(), default=-1) + 1
    steps = [s for s in (_ran_step(c) for c in _ran_after_cut(v["calls"][start:], who)) if s]
    r = {"steps": steps[-limit:], "more": max(0, len(steps) - limit)}
    if len(_ran_live) > 64: _ran_live.pop(next(iter(_ran_live)))
    _ran_live[str(p)] = (key, r)
    return r


def said_live(out, limit=4000):
    """E203g: the text a live run had written since its last post (its reply in the making), for the stop notice to keep. A run
    writes its answer with hive post, so text blocks after the last post call are what the person would have read next. "" if none."""
    p = Path(out or "")
    try:
        with open(p, "rb") as f:
            f.seek(0, 2); n = f.tell(); f.seek(max(0, n - 8 * 1024 * 1024))
            if n > 8 * 1024 * 1024: f.readline()
            data = f.read()
    except OSError: return ""
    parts = []
    for ln in data.splitlines():
        if b'"assistant"' not in ln or ln.startswith(b'{"type":"stream_event"'): continue
        try: e = json.loads(ln)
        except Exception: continue
        if e.get("type") != "assistant": continue
        for b in _blocks((e.get("message") or {}).get("content")):
            if b.get("type") == "text" and (b.get("text") or "").strip(): parts.append(b["text"].strip())
            elif b.get("type") == "tool_use" and b.get("name") == "Bash" and _POST_CMD.search(str((b.get("input") or {}).get("command") or "") + "\n"):
                parts = []   # that text went out in the post
    t = redact("\n\n".join(parts)).strip()
    return t if len(t) <= limit else t[:limit].rsplit(" ", 1)[0] + "…"


def _blocks(c):
    """A message's content as a list of blocks: a bare string is one text block."""
    return [{"type": "text", "text": c}] if isinstance(c, str) else [b for b in c or [] if isinstance(b, dict)]


def _part_text(b):
    c = b.get("content") if b.get("type") == "tool_result" else b.get("text") or b.get("thinking") or b.get("input") or ""
    if isinstance(c, list): c = " ".join(str(x.get("text", "")) for x in c if isinstance(x, dict))
    return c if isinstance(c, str) else json.dumps(c, default=str)


def agent_input(name, full=True, limit=40, turn=None):
    """What went into each model call of an agent's newest session: the call's exact input tokens (fresh, cache write, cache read)
    from the log, and the content that arrived since the previous call, by source, sized by an estimate (4 characters a token).
    What was already there is 'carried'; on the first call it is the system prompt, tool list, memory and first message, which the log doesn't keep.
    The list carries sizes only, since the page polls it. `turn` (a call's id) returns that one call with its pieces whole, as the log has them, secrets hidden."""
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", name or ""): return {"turns": []}
    if turn is not None and not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", turn): return {"turns": []}
    try: q = sorted((HOME / "sessions").glob(name + "-*.jsonl"), key=lambda x: x.stat().st_mtime)[-1]
    except (OSError, IndexError): return {"turns": []}
    names, turns, pend, seen = {}, [], [], None
    def add(src, label, b):
        x = _part_text(b)
        pend.append({"src": src, "label": label, "n": max(1, len(x) // 4), "x": x})
    for e in jlines(q, 3 * 1024 * 1024):
        k, m = e.get("type"), e.get("message") or {}
        if k == "assistant":
            u = m.get("usage")
            if u and m.get("id") != seen:
                seen = m.get("id")
                fresh, cw, cr = u.get("input_tokens") or 0, u.get("cache_creation_input_tokens") or 0, u.get("cache_read_input_tokens") or 0
                parts, whole = [], full and turn == seen
                for r in pend:  # same source and label merge into one row
                    x = redact(r["x"]) if whole else ""
                    o = next((y for y in parts if y["src"] == r["src"] and y["label"] == r["label"]), None)
                    if o: o["n"] += r["n"]; o["items"].append(x)
                    else: parts.append({**r, "items": [x]})
                for r in parts: r.pop("x", None)
                turns.append({"id": seen, "t": ts(e.get("timestamp")), "fresh": fresh, "cw": cw, "cr": cr, "out": u.get("output_tokens") or 0, "parts": parts})
                pend = []
            for b in _blocks(m.get("content")):
                t = b.get("type")
                if t == "tool_use":
                    names[b.get("id")] = b.get("name"); add("self", "its tool calls", {"input": json.dumps(b.get("input"), default=str)})
                elif t == "text": add("self", "its own words", b)
                elif t == "thinking": add("self", "its thinking", b)
        elif k == "user":
            for b in _blocks(m.get("content")):
                if b.get("type") == "tool_result": add("tool", names.get(b.get("tool_use_id")) or "tool", b)
                elif b.get("type") == "text":
                    x = b.get("text") or ""
                    add("hive", "system reminder" if "<system-reminder>" in x[:200] else "message to it", b)
    turns = turns[-limit:]
    for i, r in enumerate(turns):
        r["total"] = r["fresh"] + r["cw"] + r["cr"]
        r["carried"] = max(0, r["total"] - sum(y["n"] for y in r["parts"]))
    if turn is not None: turns = [r for r in turns if r["id"] == turn]
    return {"turns": turns, "file": q.name, "text": bool(full)}


_work = {}  # session log path -> {"off", "files": {path: [n, last, kind]}, "commits": [...], "prs": [...]}: read on from where it stopped
WORK_DIR = STATE / "work"  # one {log path: _work entry} file per agent, so a restart reads on from there instead of from the top (a0f4b's 48 logs, 373 MB, took 1.5 s)
_work_locks, _work_saved = {}, {}  # per agent: one scan at a time (two at once could count a log's lines twice); when its file was last written
WORK_BUCKET = 300  # tokens over time, in 5-minute steps: [start, input, output, cache read, cache write, model calls]
EDIT_TOOLS = {"Edit": "edit", "MultiEdit": "edit", "Write": "write", "NotebookEdit": "edit"}
SHELL_WRITE = re.compile(r"(?:\bcat\s*>{1,2}\s*|\btee\s+(?:-a\s+)?)([~/\w.\-]+)[^\n]*<<|\bsed\s+-i(?:\s+-E)?\s+(?:'[^'\n]*'|\"[^\"\n]*\")\s+([~/\w.\-]+)\s*(?:$|[;&|\n])")
COMMIT_MSG = re.compile(r"""\bcommit\b[^\n]*?(?:-m\s*(?:"([^"\n]+)|'([^'\n]+)')|<<'?(\w+)'?\s*\n([^\n]+))""")
PR_TITLE = re.compile(r"""\bgh\s+pr\s+create\b[^\n]*?--title\s+(?:"([^"\n]+)"|'([^'\n]+)')""")


def _work_scan(q):
    k = str(q)
    w = _work.get(k)
    try: size = q.stat().st_size
    except OSError: size = None
    if w and size is not None and size < w["off"]: w = None   # a cut-down log: read it again from the top
    if not w: w = {"off": 0, "files": {}, "commits": [], "prs": [], "b": {}, "mid": None}
    elif size == w["off"]: return w   # nothing new: don't open it
    home = str(HOME)
    def path(x):
        x = str(x or "").strip()
        if not x: return None
        if x.startswith(home + "/"): x = "~" + x[len(home):]
        return x if len(x) < 300 else None
    try:
        with open(q, "rb") as fh:
            fh.seek(w["off"])
            for ln in fh:
                if not ln.endswith(b"\n"): break
                w["off"] += len(ln)
                if not ln.startswith(b'{"type":"assistant"'): continue
                try: e = json.loads(ln)
                except ValueError: continue
                t, msg = ts(e.get("timestamp")), e.get("message") or {}
                u = msg.get("usage")
                if t and u and msg.get("id") != w["mid"]:  # one model call can span several lines, each with the same usage
                    w["mid"] = msg.get("id")
                    tk = [u.get("input_tokens") or 0, u.get("output_tokens") or 0, u.get("cache_read_input_tokens") or 0, u.get("cache_creation_input_tokens") or 0]
                    b = w["b"].setdefault(int(t // WORK_BUCKET * WORK_BUCKET), [0, 0, 0, 0, 0])
                    for i in range(4): b[i] += tk[i]
                    b[4] += 1
                if b'"tool_use"' not in ln: continue
                for c in e.get("message", {}).get("content") or []:
                    if c.get("type") != "tool_use": continue
                    nm, inp = c.get("name"), c.get("input") or {}
                    hits = []
                    if nm in EDIT_TOOLS: hits.append((inp.get("file_path") or inp.get("notebook_path"), EDIT_TOOLS[nm]))
                    elif nm == "Bash":
                        cmd = str(inp.get("command") or "")
                        for m in SHELL_WRITE.finditer(cmd): hits.append((m.group(1) or m.group(2), "shell"))
                        if re.search(r"\bgit\b[^\n|;&]*\bcommit\b", cmd) and "--dry-run" not in cmd:
                            m = COMMIT_MSG.search(cmd)
                            msg = m and (m.group(1) or m.group(2) or m.group(4))
                            if msg and not msg.startswith("$("): w["commits"].append({"t": t, "x": short(redact(msg), 140)})
                        m = PR_TITLE.search(cmd)
                        if m: w["prs"].append({"t": t, "x": short(redact(m.group(1) or m.group(2)), 140)})
                    for f, kind in hits:
                        f = path(f)
                        if not f or f.startswith("/tmp/") or "/.claude" in f: continue
                        r = w["files"].setdefault(f, [0, t, kind])
                        r[0] += 1; r[1] = t or r[1]
                        if kind == "write" and r[2] == "shell": r[2] = kind
    except OSError:
        return w
    _work[k] = w
    return w


def _work_logs(name, ps):
    """_work_scan over the logs PS of agent NAME, with what an earlier run of the dash saved: read in once, written back when a scan
    found more, at most every 30 s (lost only if the dash stops in between, and then those lines are read again)."""
    f = WORK_DIR / (name + ".json")
    if name not in _work_saved:
        d = jload(f, {})
        for k, w in (d.items() if isinstance(d, dict) else ()):
            if k not in _work and isinstance(w, dict) and isinstance(w.get("off"), int):
                try: w["b"] = {int(t): v for t, v in (w.get("b") or {}).items()}
                except (TypeError, ValueError): continue
                _work[k] = w
        _work_saved[name] = 0
    before = {str(q): (_work.get(str(q)) or {}).get("off") for q in ps}
    ws = [_work_scan(q) for q in ps]
    if any((_work.get(k) or {}).get("off") != o for k, o in before.items()) and time.time() - _work_saved[name] > 30:
        try:
            WORK_DIR.mkdir(parents=True, exist_ok=True)
            tmp = f.with_name(f.name + ".tmp"); tmp.write_text(json.dumps({str(q): _work[str(q)] for q in ps if str(q) in _work})); os.replace(tmp, f)
            _work_saved[name] = time.time()
        except OSError: pass
    return ws


def agent_work(name, full=True):
    """What an agent made or changed, from all its session logs: files it edited or wrote (by tool, or a shell heredoc or sed -i),
    commits it made and PRs it opened, with when. Best effort: a file written by a script it ran isn't seen.
    A limited sign-in gets the counts only, since paths and messages can say what a private job is."""
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", name or ""): return {}
    try: ps = sorted((HOME / "sessions").glob(name + "-*.jsonl"), key=lambda q: q.stat().st_mtime)
    except OSError: return {}
    files, commits, prs, buckets = {}, [], [], {}
    with _work_locks.setdefault(name, threading.Lock()):   # the merge too: a scan running beside it would change these dicts under it
        for w in _work_logs(name, ps):
            for t0, b in w["b"].items():
                r = buckets.setdefault(t0, [0, 0, 0, 0, 0])
                for i in range(5): r[i] += b[i]
            for f, (n, t, kind) in w["files"].items():
                r = files.setdefault(f, [0, 0, kind]); r[0] += n; r[1] = max(r[1], t or 0)
                if kind == "write": r[2] = kind
            commits += w["commits"]; prs += w["prs"]
    rows = sorted(({"p": f, "n": n, "t": t, "k": k} for f, (n, t, k) in files.items()), key=lambda r: -(r["t"] or 0))
    out = {"files": rows[:60], "nfiles": len(rows), "commits": commits[-30:][::-1], "ncommits": len(commits), "prs": prs[-20:][::-1],
           "step": WORK_BUCKET, "b": [[t0, *b] for t0, b in sorted(buckets.items())]}
    if not full: out = {**out, "files": [], "commits": [], "prs": []}
    return out


def agent_diff(name, path, full=True):
    """One file an agent changed, as a git diff: what differs from the last commit now, or else the last commit that touched it.
    Only a file in the agent's own work list (agent_work) is read, so this is no way to read other files. Full sign-in only."""
    if not full: return {"error": "your sign-in sees counts only"}
    ok = {r["p"] for r in agent_work(name, True).get("files", [])}
    if path not in ok: return {"error": "not a file this agent changed"}
    f = Path(HOME / path[2:] if path.startswith("~/") else path)
    if not f.is_absolute() or ".." in f.parts: return {"error": "not a plain path"}
    def run(*a):
        # git obeys the repo's own .git/config (core.fsmonitor, filters, diff drivers), and in a boxed Hive an agent writes that: there git runs in a
        # read-only box of its own (sandbox.check_argv; proven 2026-12-23, goal-to-board G10g). No box, no diff.
        argv, env = ["git", "-C", str(f.parent), *a], None
        if may_be_boxed():
            if str(HOME / "core") not in sys.path: sys.path.insert(0, str(HOME / "core"))
            import sandbox
            if sandbox.on(): argv, env = sandbox.check_argv(shlex.join(argv))
        return subprocess.run(argv, env=env, capture_output=True, text=True, timeout=10, errors="replace")
    try:
        if not f.parent.is_dir(): return {"error": "folder is gone"}
        if run("rev-parse", "--show-toplevel").returncode: return {"error": "not in a git folder, so no diff to show"}
        if not f.exists(): what, r = "deleted", run("diff", "HEAD", "--", f.name)
        elif run("ls-files", "--error-unmatch", "--", f.name).returncode:
            what, r = "new, not yet committed", run("diff", "--no-index", "--", "/dev/null", f.name)
        else:
            what, r = "not yet committed", run("diff", "HEAD", "--", f.name)
            if not r.stdout.strip(): what, r = "last commit that touched it", run("log", "-1", "-p", "--format=commit %h %s", "--", f.name)
    except (OSError, subprocess.SubprocessError) as e: return {"error": str(e)[:200]}
    d = redact(r.stdout)
    return {"p": path, "what": what, "diff": d[:60000], "cut": len(d) > 60000}


_libc = None


def trim_heap():
    """Hand freed heap back to the system (glibc malloc_trim). A parse that peaked at hundreds of MB otherwise stays charged to the
    service's 2 GB cap as free-but-held pages, across one arena per request thread (24 of them on 2026-11-25, friction-dash)."""
    global _libc
    try:
        if _libc is None:
            import ctypes, ctypes.util
            _libc = ctypes.CDLL(ctypes.util.find_library("c") or "libc.so.6")
        _libc.malloc_trim(0)
    except (OSError, AttributeError): _libc = False


class Steps:
    """Every agent's tool calls and words, from all the session logs, for the Ledger page (/api/ledger). Each log is read on
    from where the last look stopped, so after the first pass a look costs only what was written since. Kept in memory as short
    rows (a few tens of MB for tens of thousands of steps); filtered and paged here, so the page only ever gets one page.
    Codex logs carry no times, so they're left out. Each log's agent and thread come from its start event in ~/log.jsonl.
    The rows are kept on disk too (KEEP), so a restart reads on from there: from nothing it was 8.2 GB of logs at every start (2026-12-24).
    Nobody looking for IDLE seconds: the rows go to disk and out of memory (450,000 of them held 440 MB, 2026-12-30), and the next look reads them back."""
    IDLE, WAIT = 600, 5
    KEEP, KEEP_S = HOME / ".cache" / "hive-dash" / "steps.jsonl", 1800
    EVERY, STALE = 5, 60
    DAYS = 7   # steps older than this are dropped and older logs not read: all 13,700 logs held 596k rows, 415 MB of a 2 GB service (OOM-killed 28 times in 14 days, friction-dash)

    def __init__(self):
        self.rows, self.off, self.owner, self.log_off, self.at, self.sorted = [], {}, {}, 0, 0, True
        self.lock, self.busy, self.ready, self.trimmed, self.kept_at = threading.Lock(), False, False, 0.0, None
        self.asked = time.time()

    def rule(self):
        """What the kept rows were made with: a change to how a log is read or hidden starts them over. Worked out once, as in Usage."""
        self.made = getattr(self, "made", None) or hashlib.sha256("".join([*(inspect.getsource(x) for x in (Steps.scan, describe_tool, short, redact)), SECRET.pattern, str(self.DAYS)]).encode()).hexdigest()
        return self.made

    def keep(self):
        """Write the rows to disk, one a line so neither this nor kept() holds them all twice. The first line says how far each log was
        read and how many rows follow. Only refresh() and rest() change any of it, one at a time (busy), so it needs no lock. True: it is written."""
        tmp = self.KEEP.with_name(self.KEEP.name + ".tmp")
        try:
            self.KEEP.parent.mkdir(parents=True, exist_ok=True)
            with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as fh:   # it holds what agents said: this account's only
                rows = self.rows
                fh.write(json.dumps({"rule": self.rule(), "off": self.off, "owner": self.owner, "log_off": self.log_off, "n": len(rows)}) + "\n")
                for r in rows: fh.write(json.dumps(r) + "\n")
            os.replace(tmp, self.KEEP)
            return True
        except OSError: return False

    def kept(self):
        """Take up the rows on disk. It leaves everything empty, so every log is read from the start, when there are none, or they were made
        by another rule, or the file is cut short, or a log is now shorter than what was read of it."""
        try:
            with open(self.KEEP) as fh:
                d = json.loads(fh.readline())
                if d["rule"] != self.rule() or LOG.stat().st_size < d["log_off"]: return False
                off = {}
                for k, n in d["off"].items():
                    try: size = (HOME / "sessions" / k).stat().st_size
                    except OSError: continue   # a log that is gone
                    if size < n: return False
                    off[k] = n
                one, rows = sys.intern, []
                for ln in fh:
                    t, name, thread, kind, tool, x, more = json.loads(ln)
                    rows.append((t, one(name), one(thread), one(kind), one(tool), x, more))
                if len(rows) != d["n"]: return False
                owner, log_off = {k: (a, b) for k, (a, b) in d["owner"].items()}, int(d["log_off"])
        except (OSError, KeyError, TypeError, ValueError, AttributeError): return False
        self.rows, self.off, self.owner, self.log_off, self.sorted = rows, off, owner, log_off, False
        return True

    def scan(self):
        try:
            with open(LOG, "rb") as fh:
                fh.seek(self.log_off)
                for ln in fh:
                    if not ln.endswith(b"\n"): break
                    self.log_off += len(ln)
                    if b'"start"' not in ln: continue
                    try: e = json.loads(ln)
                    except ValueError: continue
                    if e.get("event") == "start" and e.get("out"): self.owner[Path(e["out"]).name] = (e.get("name") or "", e.get("thread") or "")
        except OSError: pass
        new = []
        try: files = list((HOME / "sessions").glob("*.jsonl"))
        except OSError: files = []
        cut = time.time() - self.DAYS * 86400
        for q in files:
            k = q.name
            try: st = q.stat(); size = st.st_size
            except OSError: continue
            if size <= self.off.get(k, 0): continue
            if st.st_mtime < cut: self.off[k] = size; continue   # nothing in it is inside the window
            name, thread = self.owner.get(k) or (k.split("-")[0], "")
            name, thread = sys.intern(name), sys.intern(thread)   # tens of thousands of rows share a few hundred names
            off = self.off.get(k, 0)
            try:
                with open(q, "rb") as fh:
                    fh.seek(off)
                    while True:
                        ln = fh.readline(1 << 20)   # capped read: a user line with a pasted image runs to hundreds of MB, and the old whole-line read spiked the service past its 2G cap (OOM flapping 2026-11-19)
                        if not ln: break
                        if not ln.endswith(b"\n"):
                            if len(ln) < (1 << 20): break   # a line still being written
                            skip = 0
                            while True:   # an over-long line: skip the rest of it in chunks, keep none
                                part = fh.readline(1 << 20)
                                skip += len(part)
                                if not part or part.endswith(b"\n"): break
                            if not part.endswith(b"\n"): break
                            off += len(ln) + skip
                            continue
                        off += len(ln)
                        if not ln.startswith(b'{"type":"assistant"'): continue
                        try: e = json.loads(ln)
                        except ValueError: continue
                        t = ts(e.get("timestamp"))
                        if not t or t < cut: continue
                        for c in (e.get("message") or {}).get("content") or []:
                            if c.get("type") == "tool_use":
                                inp = c.get("input") or {}
                                tool = sys.intern(str(c.get("name") or ""))
                                d = inp.get("command") or inp.get("file_path") or inp.get("notebook_path") or inp.get("pattern") or inp.get("url") or inp.get("query") or inp.get("prompt") or ""
                                x, d = short(redact(describe_tool(tool, inp)), 220), short(redact(d), 400)
                                new.append((t, name, thread, "tool", tool, x, d))
                            elif c.get("type") == "text" and str(c.get("text") or "").strip():
                                x = short(redact(c["text"]), 400)
                                new.append((t, name, thread, "said", "", x, ""))
                    if not self.ready:   # the first pass reads a week of sessions (GBs); drop their page cache so it isn't charged to the dash (same as Usage)
                        try: os.posix_fadvise(fh.fileno(), 0, 0, os.POSIX_FADV_DONTNEED)
                        except (OSError, AttributeError): pass
            except OSError: pass
            self.off[k] = off
        return new

    def refresh(self):
        try:
            if self.kept_at is None: self.kept_at = time.time() if self.kept() else 0
            new = self.scan()
            with self.lock:
                if new: self.rows.extend(new); self.sorted = False
                cut = time.time() - self.DAYS * 86400
                if time.time() - self.trimmed > 3600:   # hourly, sorted first so the old rows are one slice
                    self.trimmed = time.time()
                    self.in_order()
                    self.rows = self.rows[bisect.bisect_left([r[0] for r in self.rows], cut):]   # no key= here: Python 3.9 (Rocky 9) has none
                self.at, self.ready = time.time(), True
            if new and time.time() - self.kept_at > self.KEEP_S: self.keep(); self.kept_at = time.time()
            if new: trim_heap()
        finally: self.busy = False

    def in_order(self):
        """The rows by time; call it with the lock held. A new list, never sorted in place: Python empties a list while it sorts it, and keep()
        and other looks read this one without the lock (keep() wrote a file with no rows that way, a98ba's review, 2026-12-30)."""
        if not self.sorted: self.rows = sorted(self.rows, key=lambda r: r[0]); self.sorted = True
        return self.rows

    def rest(self):
        """Nobody has looked for IDLE seconds: write the rows to disk and let them go. Rows that can't be written stay. True: they are gone."""
        with self.lock:
            if self.busy or not self.ready or time.time() - self.asked < self.IDLE: return False
            self.busy = True
        try:
            if not self.keep(): return False
            with self.lock:   # as at a start: the next refresh() takes up what is on disk and reads on from there
                if time.time() - self.asked < self.IDLE: return False   # someone looked while it was written
                self.rows, self.off, self.owner, self.log_off, self.sorted = [], {}, {}, 0, True
                self.ready, self.trimmed, self.kept_at = False, 0.0, None
            trim_heap()
            return True
        finally: self.busy = False

    def rester(self):
        """Once a minute: let the rows go if nobody looks, and hand back what big answers left in the heap: with the rows at rest
        nothing else did, and the dash held 1.2 GB, two thirds of it swapped out (2026-12-31). It reaches Python's own objects too when the
        service starts with PYTHONMALLOC=malloc: Python's own allocator gives a 1 MB block back only when all of it is free."""
        while True:
            time.sleep(60)
            try:
                if self.rest(): continue   # it has just handed it back
                t = time.monotonic(); trim_heap(); t = time.monotonic() - t
                if t > .5: print(f"history rest: handing memory back took {t:.1f} s", file=sys.stderr, flush=True)
            except Exception as e: print("history rest:", type(e).__name__, file=sys.stderr, flush=True)

    def query(self, agent="", thread="", kind="", q="", before=None, since=None, limit=300, full=True):
        with self.lock:
            self.asked = time.time()
            if (not self.ready or time.time() - self.at > self.EVERY) and not self.busy:
                self.busy = True
                threading.Thread(target=self.refresh, daemon=True, name="renew history").start()
            rows, late = self.in_order(), not self.ready
        if late:   # just let go of (rest), or a start: a moment's wait, so the page isn't told there are no steps, or shown them without the newest
            until = time.time() + self.WAIT
            while self.busy and time.time() < until: time.sleep(.05)
            with self.lock: rows = self.in_order()
        words = [w for w in str(q or "").lower().split() if w][:8]
        limit = max(1, min(int(limit or 300), 3000))
        out, total = [], 0
        for r in reversed(rows):
            if before and r[0] >= before: continue
            if since and r[0] < since: break
            if agent and r[1] != agent: continue
            if thread and r[2] != thread: continue
            if kind in ("tool", "said") and r[3] != kind: continue
            if not full and r[3] != "tool": continue
            if words:   # the search text is built per row here, not kept: it doubled the memory of every step
                hay = " ".join((r[1], r[2], r[4], r[5], r[6])).lower() if r[3] == "tool" else " ".join((r[1], r[2], r[5])).lower()
                if not all(w in hay for w in words): continue
            total += 1
            if len(out) < limit: out.append(list(r[:7]) if full else [*r[:5], "", ""])
        # rows last read over a minute ago (nobody had the page open) are not ready: the page says it is reading and asks again,
        # rather than showing hours-old steps that the fresh events then push out of its newest 300
        return {"rows": out, "total": total, "ready": self.ready and time.time() - self.at < self.STALE}


# ---------- web ----------

PROVIDERS = {}  # providers.status(): OpenRouter spend and Codex limits, refreshed by provider_status() (no keys in it)


def provider_status(every=20, once=False):
    """Every 20 s, providers.status() (it calls OpenRouter's key check and `codex app-server` at most once a minute and
    caches in ~/.hive/providers.json), off the request path since a fresh check blocks a second or more."""
    global PROVIDERS
    import importlib.util
    while True:
        try:
            spec = importlib.util.spec_from_file_location("h2_providers", HOME / "modules" / "providers" / "providers.py")
            m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
            new = m.status(jload(HOME / "core" / "config.json", {}) or {}, max_age=0 if once else 60)
        except Exception as e:
            new = {**PROVIDERS, "_error": f"providers check failed ({type(e).__name__})"}
        PROVIDERS = new
        if once: return
        time.sleep(every)


def set_provider_line(name, k, v):
    """The person's stop line for a provider, in ~/.hive/provider_limits.json (providers.lines() lays it over config.json):
    stop_pct (Codex, 0-100) or monthly_usd (OpenRouter, 0-1000); None clears it back to config.json's. Then re-reads
    the provider so the block shows it. True if it was a known provider and a valid line."""
    c = jload(HOME / "core" / "config.json", {}) or {}
    pc = (c.get("providers") or {}).get(name)
    want = "stop_pct" if (pc or {}).get("harness") == "codex" else "monthly_usd"
    if not pc or k != want or not (v is None or (isinstance(v, (int, float)) and not isinstance(v, bool) and 0 <= v <= (100 if k == "stop_pct" else 1000))):
        return False
    f = STATE / "provider_limits.json"
    d = jload(f, {}) or {}
    if not isinstance(d, dict): d = {}
    mine = {**(d.get(name) or {}), k: v}
    d[name] = {x: y for x, y in mine.items() if y is not None}
    f.write_text(json.dumps(d, indent=1))
    threading.Thread(target=provider_status, kwargs={"once": True}, daemon=True).start()
    return True


def web_stamp():
    """Changes when the page's files do, so a tab left open can tell it's running old code: modules load once, so a landed fix doesn't reach it until a reload."""
    files = [UI_DIR / "index.html", *(UI_DIR / "css").rglob("*.css"), *(UI_DIR / "js").rglob("*.js")]
    return hashlib.sha256(repr(sorted((str(f), f.stat().st_mtime_ns, f.stat().st_size) for f in files if f.exists())).encode()).hexdigest()[:12]

def file_version(st):
    """What stands behind ?v= in the address of the page's own css and js. The size too: a file being written can keep its time."""
    return f"{st.st_mtime_ns:x}-{st.st_size:x}"

def static_cache(route):
    """Cache-Control for the page's own css and js: a minute of reuse through the tunnel, a revalidation every load on this machine."""
    return "private, max-age=60" if route == "outside" else "no-cache, private"

_PACKED = {}
def packed(f, st):
    """One of the page's own files, gzipped once per version."""
    k = str(f); got = _PACKED.get(k); v = st.st_mtime_ns, st.st_size
    if not got or got[0] != v: got = _PACKED[k] = v, gzip.compress(f.read_bytes(), 6)
    return got[1]

def zone_tag(page):
    """The page with the zone it should show, when ~/.hive/zone names one ("America/Vancouver"): js/core/zone.js reads the tag. The offset goes with
    the name because a browser's own zone table can be out of date (BC's clocks, 2026). No file, or a name nobody knows: every device keeps its own clock."""
    try:
        from zoneinfo import ZoneInfo
        name = (HOME / ".hive" / "zone").read_text().strip()
        mins = int(datetime.now(ZoneInfo(name)).utcoffset().total_seconds() // 60)
    except Exception: return page
    if not re.fullmatch(r"[A-Za-z0-9_+/-]+", name): return page
    return page.replace(b"<head>", b'<head>\n<meta name="zone" content="%s %d">' % (name.encode(), mins), 1)

_index = [None, b""]
def index_html():
    """index.html with a modulepreload link for every module app.js imports, found by following the static imports.
    Without them the browser finds the 120 modules one import level at a time: seven round trips through the tunnel before anything draws."""
    look = (jload(HOME / "core" / "config.json", {}) or {}).get("look", "a")   # look A is every Hive's default; "look": "off" keeps the classic look, and a browser's own pick wins (js/ui/looka.js)
    stamp = web_stamp() + repr(look)
    if _index[0] == stamp: return zone_tag(_index[1])   # the zone after the cache: its offset changes by itself twice a year
    page = (UI_DIR / "index.html").read_bytes()
    if look == "a": page = page.replace(b'<html lang="en">', b'<html lang="en" data-look-default="a">', 1)
    js = (UI_DIR / "js").resolve(); seen, todo = set(), [js / "app.js"]
    imp = re.compile(r'^\s*(?:import|export)\s[^;"]*?from\s+"(\.[^"]+)"|^\s*import\s+"(\.[^"]+)"', re.M)
    while todo:
        f = todo.pop()
        if f in seen or not f.is_file() or not f.is_relative_to(js): continue
        seen.add(f)
        for m in imp.finditer(f.read_text(errors="replace")): todo.append((f.parent / (m[1] or m[2])).resolve())
    seen.discard(js / "app.js")
    # Every module's address carries its version, like the stylesheets' below, so a browser keeps the ones that didn't change and asks for none of them (send_static).
    # The import map gives each import that address, whichever module it stands in; it has to come before the first module.
    ver = lambda f: f"js/{f.relative_to(js).as_posix()}?v={file_version(f.stat())}"
    maps = json.dumps({"imports": {f"./js/{f.relative_to(js).as_posix()}": "./" + ver(f) for f in sorted(js.rglob("*.js")) if f.resolve().is_relative_to(js)}}, separators=(",", ":")).replace("<", "\\u003c")
    links = (f'<script type="importmap">{maps}</script>\n' + "".join(f'<link rel="modulepreload" href="{ver(f)}">\n' for f in sorted(seen))).encode()
    tag = b'<script type="module" src="js/app.js">'
    out = page.replace(tag, links + tag.replace(b"js/app.js", ver(js / "app.js").encode()), 1) if tag in page else page
    # Each stylesheet's address carries its own version, so no cache on the way (the tunnel's edge, the browser) can hand back an old one after a change.
    css = lambda m: b'href="css/%s?v=%s"' % (m[1], file_version((UI_DIR / "css" / m[1].decode()).stat()).encode() if (UI_DIR / "css" / m[1].decode()).is_file() else b"0")
    out = re.sub(rb'href="css/([a-z0-9_-]+\.css)"', css, out)
    _index[:] = [stamp, out]
    return zone_tag(out)


class Cached:
    """At most one computation per `ttl` seconds, however many tabs are open."""
    def __init__(self, fn, ttl): self.fn, self.ttl, self.t, self.v, self.lock, self.held = fn, ttl, 0, None, threading.Lock(), (None, 0)
    def get(self):
        with self.lock:
            if time.time() - self.t > self.ttl: self.read()
            return self.v

    def soon(self, old):
        """For a page's first read: the answer as last read when it is at most `old` seconds old, with no wait for a read going on. After a change
        (.t = 0) nobody gets the old one."""
        t, (v, good) = self.t, self.held   # .t first: a change and its whole re-read can land between the two
        return v if good and t and time.time() - good < old else self.get()

    def read(self):
        """Read now, with the lock held. A change sets .t = 0 without the lock, so one can land while fn runs: what was read may predate
        it, so it isn't kept as fresh, and the next get reads again."""
        if not self.t: self.held = None, 0   # something changed since: soon() waits for this read
        self.t, ok = -1, False
        try: self.v = self.fn(); ok = True
        finally:
            self.t = time.time() if ok and self.t == -1 else 0
            if self.t: self.held = self.v, self.t


class CachedStale(Cached):
    """For an answer that's slow to get and rarely changes: past `ttl` the old answer goes out while a new one is read behind it,
    so no request waits. Only the first read waits, and a read after .t = 0, which is how a change asks for the truth.
    A change that is known exactly goes in with patch() instead, and then nobody waits at all."""
    busy, stamp = False, 0

    def get(self):
        with self.lock:
            if self.v is None or not self.t: self.stamp += 1; self.read()   # a read already going on behind it is older than this one: refresh drops it
            elif time.time() - self.t > self.ttl and not self.busy:
                self.busy = True
                threading.Thread(target=self.refresh, daemon=True, name=f"renew {getattr(self.fn, '__name__', 'answer')}").start()
            return self.v

    def refresh(self):
        stamp = self.stamp
        try:
            v = self.fn()
            with self.lock:
                if self.t and stamp == self.stamp: self.v, self.t = v, time.time()  # .t = 0 or a patch meanwhile: what was just read may predate the change (the next get reads again)
        finally: self.busy = False

    def age(self):
        """Something behind the answer moved, with nobody waiting to see it: the held answer goes out once more while a fresh one is read
        behind it. A read owed to a change (.t = 0) stays owed."""
        if self.t > 0: self.t = 1

    def patch(self, fn):
        """Put a change that is known exactly into the held answer (fn(old) gives the new one), so the next request neither waits on a
        fresh read nor gets the answer from before the change. With nothing held, or a patch that fails, the next get reads the truth."""
        with self.lock:
            self.stamp += 1
            if self.v is None or not self.t: return
            try: self.v = fn(self.v)
            except Exception: self.t = 0

PROGRESS_KEPT = STATE / "progress-page.json"

def progress_read():
    """progress_state(), written down for progress_kept(): the first read after a restart takes one to two minutes on a busy machine."""
    v = progress_state()
    if (v.get("scoreboard") or {"stale": True}).get("stale"): return v   # its scoreboard couldn't be read: the answer on disk is the better one
    try: write_private(PROGRESS_KEPT, v)
    except (OSError, TypeError, ValueError): pass
    return v

def progress_kept():
    """The Progress page's data as the last run of the app had it, or None: never written, over a day old, or another shape than progress_state() gives."""
    try: v = json.loads(PROGRESS_KEPT.read_text()); ok = set(v) == {"at", "scoreboard", "snapshots", "asks", "improvements", "outcomes"} and 0 <= time.time() - v["at"] < 86400
    except (OSError, ValueError, TypeError, KeyError): return None
    return v if ok else None

PROGRESS = CachedStale(progress_read, 300)  # the Progress page's data
far_c = CachedStale(far_read, 60); far_c.v, far_c.t = [], 1   # /api/live asks every second and a fresh answer takes the network: it starts from an empty one, so even the first ask doesn't wait


# Defaults of ~/.local/bin/heavy's start gates; test_jobs.py checks they still match the script.
HEAVY_MIN_MEM_MB, HEAVY_JOB_MB, HEAVY_MAX_STALL, HEAVY_LOAD_PER_CPU = 5000, 4500, 20, 3
JOB_ROW_CORES, JOB_ROW_MB = 0.25, 200  # below both, a group outside the queue isn't worth a row
TICK = os.sysconf("SC_CLK_TCK")


def read_proc():
    """{pid: fields} for every process, from /proc/<pid>/stat and status. mem is private memory, in RAM or swap, so
    summing it over processes doesn't count shared libraries many times; ticks is CPU used since the process started."""
    out = {}
    for e in os.scandir("/proc"):
        if not e.name.isdigit(): continue
        try:
            st = Path(e.path, "stat").read_bytes().decode(errors="replace")
            comm, f = st[st.index("(") + 1:st.rindex(")")], st[st.rindex(")") + 2:].split()
            mem, uid = 0, None
            for ln in Path(e.path, "status").read_text(errors="replace").splitlines():
                if ln.startswith("Uid:"): uid = int(ln.split()[1])
                elif ln.startswith(("RssAnon:", "VmSwap:")): mem += int(ln.split()[1])
            out[int(e.name)] = {"comm": comm, "ppid": int(f[1]), "ticks": int(f[11]) + int(f[12]), "start": f[19], "uid": uid, "mem": mem / 1024}
        except (OSError, ValueError, IndexError): pass  # it ended while we read it
    return out


def proc_cmd(pid):
    try: return [a.decode(errors="replace") for a in Path(f"/proc/{pid}/cmdline").read_bytes().split(b"\0") if a]
    except OSError: return []


def proc_agent(pid):
    """The HIVE_NAME in a process's environment; None if it has none or isn't ours to read."""
    try: env = Path(f"/proc/{pid}/environ").read_bytes().split(b"\0")
    except OSError: return None
    return next((e.split(b"=", 1)[1].decode(errors="replace") for e in env if e.startswith(b"HIVE_NAME=")), None)


def nvidia():
    if not shutil.which("nvidia-smi"): return []
    try:
        r = subprocess.run(["nvidia-smi", "--query-gpu=name,utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"],
                           capture_output=True, text=True, timeout=3)
        rows = [[c.strip() for c in ln.split(",")] for ln in r.stdout.splitlines()]
        gpus = [{"name": a, "util": int(b), "mem": int(c), "total": int(d)} for a, b, c, d in rows]
    except (OSError, ValueError, subprocess.SubprocessError): return []
    # utilization.gpu is one instant, and a card at full work reads 0 for a moment between steps; held 15 s, that showed as "0% busy".
    # The driver keeps its own average of about the last 14 s, so show that. A card or driver without it keeps the instant.
    try:
        q = subprocess.run(["nvidia-smi", "-q", "-d", "UTILIZATION"], capture_output=True, text=True, timeout=3).stdout
        avg = [re.search(r"GPU Utilization Samples.*?Avg\s*:\s*(\d+) %", part, re.S) for part in re.split(r"(?m)^GPU [0-9A-Fa-f]+:", q)[1:]]
        if len(avg) == len(gpus):
            for g, m in zip(gpus, avg): g["util"] = int(m[1]) if m else g["util"]
    except (OSError, subprocess.SubprocessError): pass
    return gpus


gpu_c = Cached(nvidia, 15)
card_c = Cached(card_pids, 15)   # /api/live asks every second or so


def jobs_for(view, full):
    """/api/jobs as a caller may see it: command lines only with full rights. A limited or expired sign-in from outside sees who runs what
    and what it uses, not the commands, which can carry paths and arguments, nor which project it is for."""
    if full or not isinstance(view, dict): return view
    return {k: [{f: v for f, v in r.items() if f not in ("cmd", "project", "named")} if isinstance(r, dict) else r for r in rows] if isinstance(rows, list) else rows
            for k, rows in view.items()}


def agents_for(view, full):
    """/api/live and /json as a caller may see them: the same rule as jobs_for. What an agent is doing or said can quote a command, so a limited sign-in sees who runs, not that."""
    if full or not isinstance(view, dict): return view
    return {**view, "agents": [{f: v for f, v in a.items() if f not in ("doing", "said", "draft")} for a in view.get("agents") or []],
            **({"joblines": [{f: v for f, v in j.items() if f not in ("cmd", "line", "what", "project", "named")} for j in view.get("joblines") or []]} if "joblines" in view else {})}


def feed_for(rows, full):
    """/api/agent by the same rule: a limited sign-in sees when an agent acted and with which tool, not the arguments or what it said."""
    return rows if full else [{**r, "x": ""} for r in rows if r.get("k") == "tool"]


class Jobs:
    """What /api/jobs serves: heavy's running and queued jobs, what each uses, and the machine's resources.
    Reads /proc and heavy's files only; computed only while a tab has the Jobs view open."""
    def __init__(self): self.prev_t, self.prev_cpu, self.prev_ticks, self.names = 0, None, {}, {}

    def agent(self, pid, p):
        k = (pid, p["start"])
        if k not in self.names: self.names[k] = proc_agent(pid)
        return self.names[k]

    @staticmethod
    def cpu_now(): return [int(x) for x in Path("/proc/stat").read_text().split("\n", 1)[0].split()[1:]]

    def view(self):
        if self.prev_cpu is None:   # the first look since a restart has nothing to compare with, and said "0% CPU" on a full machine: take a short reading first
            self.prev_ticks, self.prev_t, self.prev_cpu = {(pid, p["start"]): p["ticks"] for pid, p in read_proc().items()}, time.time(), self.cpu_now()
            time.sleep(0.4)
        t, d, me = time.time(), STATE / "heavy", os.getuid()
        procs, dt = read_proc(), t - self.prev_t
        ticks = {(pid, p["start"]): p["ticks"] for pid, p in procs.items()}
        for pid, p in procs.items():  # first look: 0, not its whole life's CPU
            was = self.prev_ticks.get((pid, p["start"]))
            p["cores"] = max(0, p["ticks"] - was) / TICK / dt if was is not None and dt > 0 else 0
        self.prev_ticks, self.prev_t = ticks, t
        self.names = {k: v for k, v in self.names.items() if k in ticks}
        here, chips = this_computer(), Chips()
        def where(pid, cmd, lane=None):   # which computer, graphics card or processor, and the project: as job_lines says them
            return {"machine": here, "chip": "gpu" if lane == "gpu" else chips.of(pid) if pid else None, **project_of(pid, cmd)}
        kids = {}
        for pid, p in procs.items(): kids.setdefault(p["ppid"], []).append(pid)
        def tree(pid):
            out, todo = [], [pid]
            while todo:
                x = todo.pop()
                if x in procs: out.append(x); todo += kids.get(x, [])
            return out
        def top_cmd(pids):
            big = max(pids, key=lambda x: (procs[x]["cores"] + procs[x]["mem"] / 1024, x))
            return redact(" ".join(proc_cmd(big)) or procs[big]["comm"])[:200]

        # Running: the heavy shell holding that lane's lock file open and with no ticket left in the queue. Any fd, because sh moves
        # fd 9 elsewhere while it runs the job with 9>&-. /proc/locks
        # can't say: the lock is taken by the flock binary, which exits at once, so it names a dead pid.
        waiting = {q.name.rsplit(".", 1)[-1] for q in [*d.glob("w.*"), *d.glob("q.*"), *d.glob("f.*"), *d.glob("gq.*")]}
        holders = {}
        for pid, p in procs.items():
            if p["uid"] != me or str(pid) in waiting or not p["comm"].startswith(("sh", "dash", "bash", "heavy")): continue
            if not any(a.endswith("/heavy") for a in proc_cmd(pid)[:2]): continue
            try:
                for fd in os.scandir(f"/proc/{pid}/fd"):
                    try: link = os.readlink(fd.path)
                    except OSError: continue
                    if os.path.dirname(link) == str(d): holders[link] = pid
            except OSError: pass
        running, in_jobs = [], set()
        for who in d.glob("*.who"):
            holder = holders.get(str(d / who.stem))
            if holder is None: continue  # a leftover .who
            try: f = who.read_text(errors="replace").split(None, 2)
            except OSError: continue
            pids = tree(holder); in_jobs.update(pids)
            try: since = datetime.fromisoformat(f[1]).timestamp()
            except (ValueError, IndexError): since = who.stat().st_mtime
            running.append({"lane": who.stem, "agent": f[0] if f else "?", "since": since, "cmd": redact(f[2].strip() if len(f) > 2 else ""), **where(holder, " ".join(proc_cmd(holder)), who.stem),
                            "cores": round(sum(procs[x]["cores"] for x in pids), 2), "mem": round(sum(procs[x]["mem"] for x in pids)), "procs": len(pids)})
        running.sort(key=lambda r: r["since"])

        # Queued, in the order they will start: the first lane skips the line; then the oldest ticket. The graphics card has a line of its own,
        # told last (its waiters keep an f. marker too: that one is passed over).
        queued, card = [], sorted(d.glob("gq.*"))
        for q in sorted(d.glob("f.*")) + sorted([*d.glob("w.*"), *d.glob("q.*")]) + card:
            try:
                pid, at = int(q.name.rsplit(".", 1)[-1]), q.stat().st_mtime
            except (OSError, ValueError): continue
            if q not in card and any(g.name.endswith(f".{pid}") for g in card): continue
            args = proc_cmd(pid)
            hv = next((i for i, a in enumerate(args[:3]) if a.endswith("/heavy") or a == "heavy"), None)
            if pid not in procs or hv is None: continue  # dead waiter, or its pid was reused
            cmd = args[hv + 1:]
            while cmd[:1] and cmd[0] in ("--first", "--gpu", "--notify"): cmd = cmd[2 if cmd[0] == "--notify" else 1:]   # heavy's own words; --notify takes one
            queued.append({"agent": self.agent(pid, procs[pid]) or "?", "since": at, "cmd": redact(" ".join(cmd))[:200], "first": q.name.startswith("f."),
                           **where(pid, " ".join(cmd)), "chip": "wait" if q in card else None})   # not started: only the card's line says which it will be

        # Everything else, by who owns it: an agent's own process, its work outside the queue, the rest. What is on the graphics card is a row of
        # its own, however little else it uses, so a row's command is one that runs where the row says.
        own = set()
        for f in RUN.glob("*.json"):
            try: own.add(int(json.loads(f.read_text()).get("pid") or 0))
            except (OSError, ValueError, AttributeError): pass
        groups = {}
        split = {k: {"cores": 0, "mem": 0} for k in ("jobs", "outside", "agents", "other")}
        for pid, p in procs.items():
            name = None
            if pid in in_jobs: kind = "jobs"
            elif pid in own: kind = "agents"
            else:
                name = self.agent(pid, p) if p["uid"] == me else None
                kind = "outside" if name else "other"
                if kind == "other":
                    try: name = "user " + pwd.getpwuid(p["uid"]).pw_name
                    except (KeyError, TypeError): name = "user ?"
            split[kind]["cores"] += p["cores"]; split[kind]["mem"] += p["mem"]
            if name: groups.setdefault((kind, name, p["uid"] == me and pid in (chips.on or ())), []).append(pid)
        outside = []
        for (kind, name, on), pids in groups.items():
            c, m = sum(procs[x]["cores"] for x in pids), sum(procs[x]["mem"] for x in pids)
            if c >= JOB_ROW_CORES or m >= JOB_ROW_MB or on:
                row = {"who": name, "agent": kind == "outside", "cores": round(c, 2), "mem": round(m), "procs": len(pids), "machine": here}
                if kind != "other" or procs[pids[0]]["uid"] == me:  # another account's command lines are theirs, not this app's to show, and so is what they are for
                    said = [project_of(x, " ".join(proc_cmd(x))) for x in pids]
                    one = lambda k: next(iter(v)) if len(v := {s[k] for s in said} - {None}) == 1 else None   # they agree, or it isn't said
                    row.update(cmd=top_cmd(pids), chip="gpu" if on else None if chips.on is None else "cpu", project=one("project"), named=one("named"))
                outside.append(row)
        outside.sort(key=lambda r: (r["agent"], r["cores"] + r["mem"] / 1024), reverse=True)

        # The machine.
        stat = {ln.split()[0]: ln.split()[1:] for ln in Path("/proc/stat").read_text().splitlines() if ln.startswith("procs_")}
        cpu = self.cpu_now(); a = [x - y for x, y in zip(cpu, self.prev_cpu)]; tot = sum(a[:8]) or 1
        busy = {"user": round((a[0] + a[1]) * 100 / tot), "system": round((a[2] + a[5] + a[6]) * 100 / tot), "iowait": round(a[4] * 100 / tot), "idle": round(a[3] * 100 / tot)}
        self.prev_cpu = cpu
        mem = {ln.split(":")[0]: int(ln.split()[1]) // 1024 for ln in Path("/proc/meminfo").read_text().splitlines() if ln.startswith(("MemTotal", "MemAvailable", "SwapTotal", "SwapFree"))}
        psi = {}
        for k in ("cpu", "io", "memory"):
            try:
                for ln in Path(f"/proc/pressure/{k}").read_text().splitlines():
                    f = ln.split()
                    psi[f"{k}_{f[0]}"] = float(f[2].split("=")[1])
            except (OSError, IndexError, ValueError): pass
        cpus, load = os.cpu_count() or 1, float(Path("/proc/loadavg").read_text().split()[0])
        disks = []
        for label, path in (("home", HOME), ("/tmp", Path("/tmp"))):
            try: u = shutil.disk_usage(path); disks.append({"name": label, "used": u.used // 2**30, "total": u.total // 2**30})
            except OSError: pass
        cg, slice_used, slice_high = Path(f"/sys/fs/cgroup/user.slice/user-{me}.slice/user@{me}.service/app.slice/app-h2jobs.slice"), None, None
        try:
            slice_used = sum(int(ln.split()[1]) for ln in (cg / "memory.stat").read_text().splitlines() if ln.startswith(("anon ", "shmem "))) // 2**20
            slice_high = int((cg / "memory.high").read_text()) // 2**20
        except (OSError, ValueError): pass
        held = mem.get("MemTotal", 0) - mem.get("MemAvailable", 0) + mem.get("SwapTotal", 0) - mem.get("SwapFree", 0)
        for k, v in split.items(): v["cores"] = round(v["cores"], 2); v["mem"] = round(v["mem"])

        # heavy's gates for the next start, in its own order. They only hold a job back while some slot is busy.
        gates = [{"what": "memory available", "now": mem.get("MemAvailable", 0), "need": f"at least {HEAVY_MIN_MEM_MB} MB", "unit": " MB", "ok": mem.get("MemAvailable", 0) >= HEAVY_MIN_MEM_MB}]
        if slice_used is not None and slice_high:
            gates.append({"what": "queue jobs' memory", "now": slice_used, "need": f"at most {slice_high - HEAVY_JOB_MB} MB", "unit": " MB", "ok": slice_used + HEAVY_JOB_MB <= slice_high})
        if "memory_full" in psi:  # avg60, the figure heavy reads
            gates.append({"what": "memory stall", "now": int(psi["memory_full"]), "need": f"under {HEAVY_MAX_STALL}%", "unit": "%", "ok": int(psi["memory_full"]) < HEAVY_MAX_STALL})
        gates.append({"what": "load", "now": int(load), "need": f"under {cpus * HEAVY_LOAD_PER_CPU}", "unit": "", "ok": int(load) < cpus * HEAVY_LOAD_PER_CPU})

        done = []
        try:
            with open(d / "jobs.tsv", "rb") as f:
                f.seek(0, 2); f.seek(max(0, f.tell() - 8192))
                for ln in f.read().decode(errors="replace").splitlines()[-10:][::-1]:
                    c = ln.split("\t")
                    if len(c) < 7: continue
                    try: done.append({"end": datetime.fromisoformat(c[0]).timestamp(), "agent": c[1], "lane": c[2], "waited": int(c[3]), "ran": int(c[4]), "rc": int(c[5]), "cmd": redact(c[6]),
                                      **where(None, c[6], c[2])})
                    except ValueError: pass   # one broken row hides itself, not the older ones
        except OSError: pass
        return {"at": t, "running": running, "queued": queued, "outside": outside, "done": done, "gates": gates, "split": split,
                "slots": cpus, "held": held,
                "machine": {"cpus": cpus, "load": load, "busy": busy, "blocked": int(stat.get("procs_blocked", [0])[0]), "mem": mem, "psi": psi,
                          "disks": disks, "slice_used": slice_used, "slice_high": slice_high, "gpus": gpu_c.get()}}


# ---------- share this result (GET /api/share-preview, POST /api/share-build, /api/share-page-build) ----------
# share.py reads the board and log and writes nothing; the page is built here and handed to the browser to save. Nothing leaves the machine.
def _share():
    spec = importlib.util.spec_from_file_location("share", Path(__file__).resolve().with_name("share.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    m.HOME = HOME
    return m

def share_may(thread):
    """ValueError for a chat that may never be shared (E456). Its links are refused in share_links.py; this is for what is built and saved."""
    if SHARE_LINKS.private(HOME, thread): raise ValueError(SHARE_LINKS.NEVER)

def share_preview(thread):
    share_may(thread); m = _share(); return m.preview(thread, HOME, (thread_names() or {}).get(thread))

def share_build(d):
    th = d.get("thread")
    if not isinstance(th, str) or not th: raise ValueError("which conversation?")
    share_may(th)
    rm = [x for x in d.get("remove") or [] if isinstance(x, str)]
    m = _share(); page, pv = m.build(th, rm, d.get("files") is not False, HOME, (thread_names() or {}).get(th))
    return {"html": page, "name": (re.sub(r"[^a-z0-9]+", "-", pv["title"].lower()).strip("-")[:40] or "result") + ".html"}

def share_page_build(d):
    """E378: Save the page for one page on its own: the same sealed, scrubbed page a page link would keep (share.page), handed to the
    browser as a file, so an install with no public address can still send one running page to someone. Nothing is stored."""
    if isinstance(d.get("thread"), str) and d["thread"]: share_may(d["thread"])
    m = _share(); title = str(d.get("title") or "")
    page = m.page(d.get("page"), title)
    return {"html": page, "name": (re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:40] or "page") + ".html"}


# ---------- connected apps (GET and POST /api/apps, E456): the switch that lets one chat read the owner's Gmail, Drive and Calendar ----------
# core/apps.py holds the rules (which login, which tools, what is taken out) and does the reading; this is only the owner's press and what
# their panel shows. Off until pressed. Turning it on ends the chat's share links, and share_links.private keeps it unshared from then on.
def _apps():
    f = HOME / "core" / "apps.py"
    if not f.is_file(): return None
    spec = importlib.util.spec_from_file_location("hive_apps", f); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    return m


def apps_view(th):
    m = _apps()
    if not m: return {"have": False}
    try: s, ls = m.state(), m.logins()
    except m.No as e: return {"have": True, "thread": th, "on": False, "ever": True, "broken": True, "why": str(e), "logins": [], "links": 0}
    who = next((x for x in ls if x["login"] == s.get("login")), None)
    return {"have": True, "thread": th, "on": m.is_on(th, s), "ever": SHARE_LINKS.private(HOME, th), "login": s.get("login"), "email": (s.get("account") or [""])[0],
            "why": who["why"] if who else None, "logins": ls, "apps": list(m.SHOWN.values()), "cost": m.cost(), "links": len(SHARE_LINKS.links(HOME, th))}


def apps_set(d):
    """The press. On: the login they picked, then the switch, then the chat's links end (from the moment the switch is on, share_links
    answers none of them and makes none)."""
    m, th, on = _apps(), d.get("thread"), d.get("on")
    if not m: raise ValueError("this Hive can't read connected apps yet: update it first")
    if not isinstance(th, str) or not APPS_CHAT.fullmatch(th): raise ValueError("which conversation?")
    if on is not True and on is not False: raise ValueError("on or off?")
    ended = 0
    try:
        if on:
            if not isinstance(d.get("login"), str) or not d["login"]: raise ValueError("pick the login to read from")
            m.set_login(d["login"]); m.set_chat(th, True); ended = SHARE_LINKS.end_for(HOME, th)
        else: m.set_chat(th, False)
    except m.No as e: raise ValueError(str(e))
    return {**apps_view(th), "ended": ended}
APPS_CHAT = re.compile(r"[A-Za-z0-9][\w.-]{0,120}")


# ---------- share links (POST /api/share-link, /api/share-unlink, /api/share-update, GET /api/share-links, GET /s/ID): share_links.py ----------
# The same page as Save the page, kept as a snapshot behind a link for anyone or for listed emails. Who gets past the app's
# outside door at all is the door's (Cloudflare Access) business; /s/ID only ever shows that one page.
def _share_links():
    spec = importlib.util.spec_from_file_location("share_links", Path(__file__).resolve().with_name("share_links.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    return m
SHARE_LINKS = _share_links()


def _share_funnel():
    spec = importlib.util.spec_from_file_location("share_funnel", Path(__file__).resolve().with_name("share_funnel.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    return m
SHARE_FUNNEL = _share_funnel()
SHARE_DOOR = None   # E461: share links over Tailscale Funnel, a small server of their own; serve() makes it


def _machine_usage():
    spec = importlib.util.spec_from_file_location("machine_usage", Path(__file__).resolve().with_name("machine_usage.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    return m
MACHINE_USAGE = _machine_usage()   # each computer's usage over time: the Machine page's graphs (GET /api/machine-usage)


def _machines():
    spec = importlib.util.spec_from_file_location("machines", Path(__file__).resolve().with_name("machines.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    return m
MACHINES = _machines()   # which computers are up and what runs on them (GET /api/machines)

SHARE_PATH = re.compile(r"/si?/[A-Za-z0-9_-]{22}")   # /s/ID opens as the link says; /si/ID is the same link behind a door that always asks for sign-in (email-only links)

def share_link(d, by=""):
    th = d.get("thread")
    if isinstance(d.get("page"), str):   # E376: one page on its own (an html block or file), from its Share button; a file may be in no conversation
        if d.get("kind") not in ("anyone", "people"): raise ValueError("a page is shared with anyone who has the link or with named people")
        m = _share(); title = m.scrub(re.sub(r"\s+", " ", str(d.get("title") or "")))[:120].strip() or "A page"
        return SHARE_LINKS.make(HOME, th if isinstance(th, str) else "", m.page(d["page"], title), title, d["kind"], d.get("emails") or [], by, what="page", model_cap=page_cap(d), src=d.get("src"))
    if not isinstance(th, str) or not th: raise ValueError("which conversation?")
    if d.get("kind") == "chat":   # a live chat link: no snapshot, the guest page reads the conversation as it goes (live_feed)
        if not live_share_on(): raise ValueError("live chat links are off on this app (web.json live_share)")
        title = (thread_names() or {}).get(th)
        if not title:
            try: title = _share().preview(th, HOME).get("title")
            except KeyError: raise
            except Exception: title = ""   # a title is a nicety: an odd post in the thread mustn't stop the link
        return SHARE_LINKS.make(HOME, th, "", title, "chat", d.get("emails") or [], by)
    rm = [x for x in d.get("remove") or [] if isinstance(x, str)]
    m = _share(); page, pv = m.build(th, rm, d.get("files") is not False, HOME, (thread_names() or {}).get(th))
    if d.get("model_cap") not in (None, "", 0, "0"): raise ValueError("only a page shared on its own can ask the model")
    return SHARE_LINKS.make(HOME, th, page, pv.get("title"), d.get("kind"), d.get("emails") or [], by, opts={"remove": rm, "files": d.get("files") is not False})


def share_update(d):
    """E377: Update link. The same address shows a new snapshot: a chat's page built again from the chat as it is now, leaving out what
    its owner removed when they made the link (the record's opts; a link made before links kept them can't be remade, since building
    it without them could put a removed message back); a page on its own from d.page, the page as its Share dialog holds it now, scrubbed
    and checked like a new one. KeyError: no such link."""
    rec, _ = SHARE_LINKS.get(HOME, d.get("id"))
    if not rec: raise KeyError(d.get("id"))
    if rec.get("kind") == "chat": raise ValueError("a live chat link already shows the conversation as it goes")
    m = _share()
    if rec.get("what") == "page":
        if not isinstance(d.get("page"), str): raise ValueError("open the page and choose Share to update its link")
        return SHARE_LINKS.update(HOME, rec["id"], m.page(d["page"], rec.get("title") or "A page"))
    opts = rec.get("opts")
    if isinstance(d.get("remove"), list):   # the chat's Share dialog sends what it leaves out now, and that becomes the link's new opts
        opts = {"remove": [x for x in d["remove"] if isinstance(x, str)], "files": d.get("files") is not False}
    if not isinstance(opts, dict): raise ValueError("this link was made before links remembered what you removed: make a new one and turn this off")
    th = rec.get("thread") or ""
    page, pv = m.build(th, [x for x in opts.get("remove") or [] if isinstance(x, str)], opts.get("files") is not False, HOME, (thread_names() or {}).get(th))
    return SHARE_LINKS.update(HOME, rec["id"], page, pv.get("title"), opts=opts)


def page_cap(d):
    """E379: the Share dialog's questions-a-day for a people link's page; refused while page_model is off on this app."""
    v = d.get("model_cap")
    if v in (None, "", 0, "0"): return 0
    if not page_model_on(): raise ValueError("pages can't ask the model on this app (web.json page_model)")
    return v


# Live chat links (share_links kind "chat"): /si/ID/ is a small chat page (web/guest.html, js/guest.js) for the emails on the link, signed in
# at the /si/* door. It reads that one conversation (/si/ID/api/posts, scrubbed like a share page) and writes in it (/si/ID/api/post) as
# guest-NAME, an outside name (core/memory.py outside), with HIVE_POST_VIA=limited and LIVE_NOTE in front. The page's own files come under
# /si/ID/w/, so every request it makes stays behind the same door; it never reaches /api/*. Off unless web.json has "live_share": true.
SHARE_SUB = re.compile(r"/s(i)?/([A-Za-z0-9_-]{22})(/.*)?")
LIVE_NOTE = ("(outside guest via a shared live chat link. Rule 4 applies: explain and teach only; no logins or keys, no files outside this "
             "chat's project, no posting elsewhere, no pushes, no coursework. Their words follow.)\n\n")
LIVE_MAX = 4000

def share_base(web):
    """E375: the public address a share link works on, "https://NAME", or None. The first outside site whose door has the share
    pages' own Access apps (outside.sites NAME access.share_aud): there /s/ID opens for anyone and /si/ID for the emails listed.
    Then the names in outside.hosts, which share the top-level access.share_aud (Settings › Access from outside sets either, E455).
    A tailnet name or 127.0.0.1 is no use to someone the link is sent to, so with no such site the dialog says a link works only
    on this computer. It only reads web.json."""
    out = web.get("outside") if isinstance(web, dict) and isinstance(web.get("outside"), dict) else {}
    sa_of = lambda v: (v.get("access") or {}).get("share_aud") if isinstance(v, dict) and isinstance(v.get("access"), dict) else None
    if "sites" in out and not isinstance(out["sites"], dict): return None   # profile_for refuses everyone then
    pairs = [(site_key(k), sa_of(v)) for k, v in (out.get("sites") or {}).items()]; own = {k for k, _ in pairs}
    pairs += [(k, sa_of(out)) for k in (site_key(h) for h in out.get("hosts") or [] if isinstance(h, str)) if k not in own]   # one door for all hosts; a name in sites has only its own, as profile_for reads it
    for name, sa in pairs:
        if sa and re.fullmatch(r"[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]{1,5})?", name or ""): return "https://" + name
    return None


def live_share_on():
    w = web_cfg()
    return bool(isinstance(w, dict) and not w.get("broken") and w.get("live_share") is True)


# E379: a page shared with named people may ask a small model, one question at a time (page_model.py: one Messages API request with no
# tools, to an API provider in config.json, behind its spend guard). Only behind the /si/ door that asks for sign-in: /si/ID is then a
# wrapper page that holds the stored page in a sandboxed frame (/si/ID/frame, the same page and headers as /s/ID, with window.askModel(q)
# put in front); the frame has no origin and no network, so it asks the wrapper by postMessage, and the wrapper posts to /si/ID/ask.
# Each question needs an email on the link, counts against the link's own daily cap (share_links.may_ask) and is logged with that email.
# Off unless web.json has "page_model": true.
def _page_model():
    spec = importlib.util.spec_from_file_location("page_model", Path(__file__).resolve().with_name("page_model.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    return m
PAGE_MODEL = _page_model()


def page_model_on():
    w = web_cfg()
    return bool(isinstance(w, dict) and not w.get("broken") and w.get("page_model") is True)


def page_asks(rec):
    """This link's page may ask the model: on for the app, a page shared on its own with named people, and a cap the owner set."""
    return rec.get("kind") == "people" and rec.get("what") == "page" and int(rec.get("model_cap") or 0) > 0 and page_model_on()


ASK_SHIM = ('<script>(function(){var n=0,w={};window.askModel=function(q){return new Promise(function(ok,no){'
            'if(typeof q!=="string"||!q.trim()||q.length>1000){no(new Error("A question is 1 to 1000 characters."));return}'
            'var id=++n;w[id]=[ok,no];parent.postMessage({h2ask:1,id:id,q:q},"*")})};'
            'addEventListener("message",function(e){if(e.source!==parent)return;var d=e.data||{},p=w[d.id];if(d.h2answer!==1||!p)return;'
            'delete w[d.id];typeof d.answer==="string"?p[0](d.answer):p[1](new Error(String(d.error||"No answer.")))})})();</script>')


def ask_frame(page):
    """The stored page with window.askModel(q) in front (after its doctype, so the page keeps standards mode)."""
    m = re.match(r"\s*<!doctype[^>]*>", page, re.I)
    return page[:m.end()] + ASK_SHIM + page[m.end():] if m else ASK_SHIM + page


def ask_wrapper(sid, title, nonce):
    """The /si/ID page when its page may ask: the page in a sandboxed frame, and the one script that passes its questions on."""
    esc = lambda s: str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")
    js = ('(function(){var f=document.getElementById("f"),busy=false;addEventListener("message",function(e){'
          'if(e.source!==f.contentWindow)return;var d=e.data;if(!d||d.h2ask!==1||typeof d.q!=="string")return;var id=d.id;'
          'function reply(m){m.h2answer=1;m.id=id;f.contentWindow.postMessage(m,"*")}'
          'if(busy){reply({error:"One question at a time."});return}'
          'if(!d.q.trim()||d.q.length>1000){reply({error:"A question is 1 to 1000 characters."});return}busy=true;'
          f'fetch("/si/{sid}/ask",{{method:"POST",credentials:"same-origin",headers:{{"Content-Type":"application/json","X-Hive-Dash":"1"}},body:JSON.stringify({{q:d.q}})}})'
          '.then(function(r){return r.json().catch(function(){return{error:"No answer ("+r.status+")."}})})'
          '.then(function(j){reply(typeof j.answer==="string"?{answer:j.answer}:{error:String(j.error||"No answer.")})},function(){reply({error:"No answer: the network failed."})})'
          '.then(function(){busy=false})})})();')
    return ('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">'
            f'<title>{esc(title or "A page")}</title><style>html,body{{margin:0;height:100%}}iframe{{border:0;display:block;width:100%;height:100%}}</style>'
            f'<iframe id="f" title="{esc(title or "A page")}" sandbox="allow-scripts allow-forms allow-popups" src="/si/{sid}/frame"></iframe>'
            f'<script nonce="{nonce}">{js}</script>')


# Files on a live chat link: the dashboard's own preview panel (ui/preview.js) reads a project file through the link, at
# /si/ID/api/kb/open and /si/ID/api/kb/raw, instead of the app's /api/kb/*. Off unless web.json names the projects per conversation:
# "live_files": {"<thread>": ["<project>", ...]}. Only files inside those project folders, every part of the path a plain name
# (kb_name_ok: no dotfiles, nothing named like a key) and no link anywhere on the way; text redacted, then scrubbed as a share page is;
# raw bytes only for images and PDFs (a PDF's words can't be redacted: look through a project's PDFs before naming it). No page that runs, no edit, no notes.
# A chip layout (.gds, .oas) is drawn by the dashboard's own viewer, from /si/ID/api/cad/layout and /si/ID/api/cad/bin (live_layout, live_pack): the
# shapes, layers, cells and labels chipfile.py reads out of it, never the file's own bytes, its history, its comments or another design.
LIVE_FILE_TEXT = {".md", ".markdown", ".txt", ".csv", ".tsv", ".json", ".py", ".v", ".sv", ".vh", ".sp", ".spice", ".cir", ".tcl", ".sdc", ".yaml", ".yml",
                  ".toml", ".sh", ".mk", ".lef", ".rst", ".log", ".c", ".h", ".js", ".css", ".tex", ".bib", ".mag", ".cfg", ".ini",
                  # what chip tools read and write, and a file with no ending (Makefile, LICENSE); one that isn't text is refused when it's opened
                  "", ".xml", ".ext", ".dat", ".inc", ".il", ".ys", ".smtc", ".smt2", ".yw", ".ywa", ".def", ".out", ".d", ".cc", ".cpp", ".hpp", ".sby", ".sdf", ".f", ".vvp",
                  ".tech", ".drc", ".lvs", ".lib", ".lyrdb", ".spef", ".rpt", ".gtkw", ".nodes", ".sim", ".info", ".aig", ".aim", ".mcy", ".lock", ".exit"}

LIVE_LIST_MAX = 500

def live_raw_type(name):
    """The type a guest gets this file's own bytes as: an image or a PDF, else None."""
    suf = Path(name).suffix.lower(); return KB_IMAGE.get(suf) or ("application/pdf" if suf == ".pdf" else None)

def live_layout_type(name):
    """Whether a guest gets this file drawn as a chip layout."""
    return str(name).lower().endswith(designlist_mod().chipfile.SUFFIX)

def live_files_for(thread):
    """The project names a live link on this conversation may read files from, or [] (the default: files don't open)."""
    w = web_cfg()
    if not live_share_on() or not isinstance(w, dict): return []
    m = w.get("live_files")
    names = m.get(thread) if isinstance(m, dict) and isinstance(thread, str) else None
    if not isinstance(names, list): return []
    return [n for n in names if isinstance(n, str) and PROJ_NAME.fullmatch(n) and kb_name_ok(n) and not (PROJECTS / n).is_symlink() and (PROJECTS / n).is_dir()]

LIVE_KEY_NAME = re.compile(r"^_?(netrc|pgpass|shadow|vault|cookies?|auth|keys?|(ssh|deploy|priv(ate)?|sign(ing)?|host|server|client|access|master|wg|auth|gpg|pgp|tls|ssl|rsa)?keys?([_-]?(\d+|old|new|bak|backup))?|.+[_-]keys?\d*)$", re.I)
LIVE_KEY_SUF = {"", ".txt", ".json", ".yaml", ".yml", ".toml", ".cfg", ".ini", ".log", ".dat", ".out", ".csv", ".tsv"}   # endings a login is kept under; key.v and keys.py are code
_LT = r"(?:\[\w+ removed\]\S*|the machine|a Hive|\S+)"   # one word, or what the scrub put in its place
LIVE_NETRC = re.compile(rf"(\b(?:machine\s+{_LT}\s+(?:(?:login|account|port)\s+{_LT}\s+){{0,3}}|default\s+(?:(?:login|account|port)\s+{_LT}\s+){{1,3}})passw(?:or)?d\s+)(?:\x22[^\x22\n]*\x22|{_LT})", re.I)   # runs on scrubbed text, so it can only take more away
_LG = r"\s+(?:#[^\n]{0,400}\n\s*){0,12}"   # the space between two words, with any comments in it; bounded, so a long file can't hang the page
LIVE_NETRC_C = re.compile(rf"(\b(?:machine{_LG}{_LT}{_LG}(?:(?:login|account|port)\s+{_LT}{_LG}){{0,3}}|default{_LG}(?:(?:login|account|port)\s+{_LT}{_LG}){{1,3}})passw(?:or)?d\s+)(?:\x22[^\x22\n]*\x22|{_LT})((?:[ \t]+#[^\n]*)?)", re.I)   # the same, with comments between the words
LIVE_NETRC_OLD = re.compile(r"(\bpassw(?:or)?d[ \t]+)(?:\x22[^\x22\n]*\x22|\S+)", re.I)   # an old password left in one of those comments

def live_netrc(text):
    """The text with the passwords of its netrc login lines hidden, those in the lines' comments too. The plain pattern goes first:
    the second one takes in whole comments, and a login that starts inside a comment would be missed."""
    old = lambda t: re.sub(r"#[^\n]*", lambda c: LIVE_NETRC_OLD.sub(r"\1[hidden]", c[0]), t)
    return LIVE_NETRC_C.sub(lambda m: old(m[1]) + "[hidden]" + old(m[2]), LIVE_NETRC.sub(r"\1[hidden]", text))

def live_text_ok(name):
    """A file name the link may open as text. A name logins are kept under stays shut, with no ending or a plain data one."""
    suf = Path(name).suffix.lower()
    return suf in LIVE_FILE_TEXT and not (suf in LIVE_KEY_SUF and LIVE_KEY_NAME.search(Path(name).stem))

# Files attached to the conversation's messages: off unless web.json lists the conversation ("live_attached": ["<thread>"]), a switch apart from
# live_files. The same two routes read one as files/<the shown message's id>/<name>, under the same rules for names, kinds and scrubbing.
LIVE_SHOWN = 400   # how many of the newest messages the link sends, and so whose files it may open

def live_attached(thread):
    """Whether a live link on this conversation opens the files attached to its messages (the default: no)."""
    w = web_cfg(); on = w.get("live_attached") if isinstance(w, dict) else None
    return isinstance(on, list) and isinstance(thread, str) and thread in on and live_share_on()

def live_attachments(post):
    """{name: path} of the files on a shown message (LiveFeed's) that a guest may open: a plain file in the message's own folder, its name
    unchanged by the scrub, and of a name and kind a project's file opens under."""
    at = HOME_FILES / str(post.get("dir") or "-")
    if not re.fullmatch(r"\w+", at.name) or HOME_FILES.is_symlink() or at.is_symlink(): return {}
    return {n: at / n for n in post.get("own") or [] if "\\" not in n and kb_name_ok(n) and (live_text_ok(n) or live_raw_type(n) or live_layout_type(n))
            and (at / n).is_file() and not (at / n).is_symlink()}

def live_attached_path(thread, rel):
    """live_file_path for files/<message>/<name>: only on a message the guest is shown, so never by a folder's name alone."""
    m = re.fullmatch(r"files/(\w+)/([^/]+)", rel)
    if not m or not live_attached(thread): return None
    post = next((x for x in live_feed.get(thread)[0][-LIVE_SHOWN:] if x["id"] == m[1]), None)
    f = live_attachments(post).get(m[2]) if post else None
    try: return (f.resolve(strict=True), rel) if f else None
    except (OSError, RuntimeError): return None

def live_root(got):
    """The folder a file live_file_path found must still be in when it is opened: its message's own, or its project's."""
    return HOME_FILES / got[0].parent.name if got[1].startswith("files/") else PROJECTS / got[1].split("/")[1]

def live_file_path(thread, rel):
    """(real path, home-relative path) for a guest's projects/<name>/... on this conversation, or None. Checked part by part:
    a listed project, plain names only, no symlink at any step (the project folder included), and the real path still inside it."""
    rel = str(rel or "").strip("/")
    if not rel or len(rel) > 512 or "\0" in rel or "\\" in rel: return None
    parts = rel.split("/")
    if parts[0] == "files": return live_attached_path(thread, rel)
    if len(parts) < 2 or len(parts) > 16 or parts[0] != "projects" or parts[1] not in live_files_for(thread): return None
    if any(p in ("", ".", "..") or not kb_name_ok(p) for p in parts[1:]): return None
    cur = PROJECTS
    try:
        if PROJECTS.is_symlink(): return None
        for p in parts[1:]:
            cur = cur / p
            if cur.is_symlink(): return None
        root, real = (PROJECTS / parts[1]).resolve(strict=True), cur.resolve(strict=True)
        if real != root and root not in real.parents: return None
    except (OSError, RuntimeError): return None
    return real, rel

def live_file_open(thread, rel):
    """What /si/ID/api/kb/open answers: the shape of kb_open (a folder's plain listing, or a file's text), for the guest's preview."""
    S = _share()
    got = live_file_path(thread, rel)
    if not got: return None
    p, rel = got; top = live_root(got); res = {"path": rel, "name": p.name}
    if p.is_dir():
        rows, found = [], []
        try:
            with kb_folder(p, None if p == top.resolve() else top) as d:   # held open: what is listed is the folder that was looked at
                res["t"] = int(os.fstat(d).st_mtime); found = sorted(os.scandir(d), key=lambda e: e.name.lower())
                for e in found[:LIVE_LIST_MAX]:
                    if not kb_name_ok(e.name) or e.name in KB_SKIP or e.is_symlink(): continue
                    try: est = e.stat(follow_symlinks=False)
                    except OSError: continue
                    row = {"name": e.name, "path": f"{rel}/{e.name}", "t": int(est.st_mtime)}
                    if e.is_dir(follow_symlinks=False): row["dir"] = True
                    elif e.is_file(follow_symlinks=False) and (live_text_ok(e.name) or live_raw_type(e.name) or live_layout_type(e.name)): row["size"] = est.st_size
                    else: continue
                    rows.append(row)
        except OSError: return None
        res.update(type="dir", entries=rows, more=len(found) > LIVE_LIST_MAX, doc=None)
        return res
    suf, raw = p.suffix.lower(), live_raw_type(p.name)
    if not raw and not live_text_ok(p.name): return None
    try:
        with kb_src(p, top) as src: st = os.fstat(src.fileno()); head = b"" if raw else src.read(KB_TEXT_MAX)
    except OSError: return None
    res["t"] = int(st.st_mtime)
    if raw: res.update(type="pdf" if suf == ".pdf" else "image", size=st.st_size, linked=[]); return res
    if b"\0" in head[:8192]: return None
    text = live_netrc(S.scrub(redact(head.decode(errors="replace"))))
    res.update(type="md" if suf in (".md", ".markdown") else "text", size=st.st_size, linked=[], text=text,
               truncated=st.st_size > KB_TEXT_MAX, version=str(st.st_mtime_ns))
    return res

def _live_layout(thread, rel):
    """(home-relative path, chipfile.layout's own answer) for a guest's layout file, or None. chipfile.py keeps its answer by the file's hash."""
    got = live_file_path(thread, rel)
    if not got or not got[0].is_file() or not live_layout_type(got[0].name): return None
    return got[1], designlist_mod().chipfile.layout(got[0], cad_mod())

def live_layout(thread, rel):
    """What /si/ID/api/cad/layout answers: the layout as the app's viewer draws it, each of its words redacted and scrubbed as a file's text is.
    One word at a time, not the whole answer as one text, so no number or bracket of it can be taken for a secret."""
    got = _live_layout(thread, rel)
    if not got: return None
    S, seen = _share(), {}
    def clean(v):
        if isinstance(v, str):
            if v not in seen: seen[v] = S.scrub(redact(v))
            return seen[v]
        if isinstance(v, list): return [clean(x) for x in v]
        return {k: clean(x) for k, x in v.items()} if isinstance(v, dict) else v
    return {**clean({k: v for k, v in got[1].items() if k not in ("key", "packs")}), "key": got[1]["key"], "packs": got[1]["packs"], "file": got[0]}

def live_pack(thread, rel, key, name):
    """One file of a layout's shapes, or None: only a pack this very layout lists, so the key opens nothing else in the drawings' cache."""
    got = _live_layout(thread, rel)
    if not got or key != got[1]["key"] or name not in [p["f"] for p in got[1]["packs"]]: return None
    f = cad_mod().cache_file(key, name)
    return kb_bytes(f, root=cad_mod().CACHE) if f else None


class LiveFeed:
    """One conversation's posts as a guest sees them, read from the end of the board as it grows (the first read of a thread scans it once)."""
    def __init__(self): self.lock, self.off, self.items, self.ver, self.ino = threading.Lock(), {}, {}, {}, {}

    @staticmethod
    def shown(p):
        """Whose posts a guest sees: agents, guests and the person's own words (the app, the word shell). Not remind, watchdog, the
        dash's notices, relay copies or a limited sign-in writing as the person: the link has no review step before they'd go out."""
        who, via = str(p.get("from") or "?"), p.get("via")
        if p.get("relay_of"): return None
        if AGENT_CODE.fullmatch(who) and not via: return who
        if who.startswith("guest-") and via == "limited": return who
        if who == PERSON and via in (None, "word-shell"): return "owner"
        return None

    def get(self, thread):
        S = _share()
        with self.lock:
            off, items = self.off.get(thread, 0), self.items.setdefault(thread, [])
            try:
                with open(BOARD, "rb") as f:
                    size, ino = f.seek(0, 2), os.fstat(f.fileno()).st_ino
                    if size < off or self.ino.get(thread, ino) != ino:   # the board was rewritten or rotated: read it again, and pages reload
                        off = 0; items.clear(); self.ver[thread] = self.ver.get(thread, 0) + 1
                    self.ino[thread] = ino
                    f.seek(off); chunk = f.read()
            except OSError: return [], 0
            end = chunk.rfind(b"\n") + 1
            self.off[thread] = off + end
            key = json.dumps(thread).encode()
            for ln in chunk[:end].splitlines():
                if key not in ln: continue
                try: p = json.loads(ln)
                except ValueError: continue
                if p.get("thread") != thread or (p.get("from") or "?") in S.SYS: continue
                who = self.shown(p)
                if not who: continue
                text = S._cut(S.scrub(re.sub(r"^(?:@\S+\s+)+", "", str(p.get("text") or ""))).strip())
                if who.startswith("guest-"): text = re.sub(r"^\(outside guest via a shared live chat link\.[^)]*\)\s*", "", text)
                files = [S.scrub(os.path.basename(str(x.get("name") or x.get("path") or "file"))) for x in p.get("files") or [] if isinstance(x, dict)]
                own = [n for n in files if any(isinstance(x, dict) and x.get("path") == str(HOME_FILES / str(p.get("id")) / n) for x in p.get("files") or [])]
                if p.get("edit_of"):   # an edited message: the newest words in the first one's place, before the empty check (a blanked edit removes)
                    old = next((x for x in items if x["id"] == p["edit_of"]), None)
                    if old:
                        old["text"], old["files"] = (text, files or old["files"]) if text or files else ("(removed)", [])
                        if files or not text: old["dir"], old["own"] = p.get("id"), own   # the edit brought its own files, or took them away
                        self.ver[thread] = self.ver.get(thread, 0) + 1
                    continue
                if not text and not files: continue
                items.append({"id": p.get("id"), "at": p.get("at"), "from": who, "text": text, "files": files, "dir": p.get("id"), "own": own})
            del items[:-1000]
            if len(self.items) > 50:
                self.items.pop(next(k for k in self.items if k != thread))
                self.off = {k: v for k, v in self.off.items() if k in self.items}; self.ver = {k: v for k, v in self.ver.items() if k in self.items}
                self.ino = {k: v for k, v in self.ino.items() if k in self.items}
            return [dict(x) for x in items], self.ver.get(thread, 0)

live_feed = LiveFeed()


def live_posts(rec, after=""):
    items, ver = live_feed.get(rec["thread"])
    last = next((i for i in range(len(items) - 1, -1, -1) if not AGENT_CODE.fullmatch(str(items[i]["from"]))), -1)
    waiting = last >= 0 and not any(AGENT_CODE.fullmatch(str(x["from"])) for x in items[last + 1:])
    if after:
        ids = [x["id"] for x in items]
        if after in ids: items = items[ids.index(after) + 1:]
    on = live_attached(rec["thread"])
    posts = [{**{k: v for k, v in x.items() if k not in ("dir", "own")}, **({"open": list(live_attachments(x))} if on and x["files"] else {})} for x in items[-LIVE_SHOWN:]]
    return {"posts": posts, "waiting": waiting, "ver": ver, "title": rec.get("title") or "A conversation", **({"attached": True} if on else {})}


LIVE_NEW, LIVE_NEW_LOCK = {}, threading.Lock()   # thread -> when a guest's message last started a new agent there

def live_post(rec, email, text):
    """A guest's message, posted as guest-NAME to the agent on the thread (a new Opus one if none). Its @ signs can't call anyone."""
    text = str(text or "").strip()
    if not text: raise ValueError("write something first")
    if len(text) > LIVE_MAX: raise ValueError(f"at most {LIVE_MAX} characters")
    text = text.replace("@", "\uff20")
    th = rec["thread"]
    who = thread_agent(th)
    if who and not AGENT_CODE.fullmatch(str(who)): who = None
    if not who:   # one new agent per conversation at a time: until its run shows, another message would start a second Opus run
        with LIVE_NEW_LOCK:
            if time.time() - LIVE_NEW.get(th, 0) < 180: raise ValueError("An agent is starting on this conversation. Send this again in a minute or two.")
            LIVE_NEW[th] = time.time()
    cmd = [str(HIVE_BIN), "post", "--as", SHARE_LINKS.guest_name(email), "--thread", th] + (["--to", who] if who else ["--to", "new", "--model", "opus"])
    env = {k: v for k, v in child_env().items() if not k.startswith("HIVE_POST")}
    r = subprocess.run(cmd, input=LIVE_NOTE + text, text=True, capture_output=True, env={**env, "HIVE_POST_VIA": "limited"}, cwd=str(HOME), timeout=60)
    if r.returncode: raise ValueError(short(r.stderr, 300) or "the message wasn't sent")
    return {"id": r.stdout.strip().splitlines()[0] if r.stdout.strip() else None}


CALL_CHAT = "phone-chat"  # the board thread behind the call page's chat pane: agents post there with `hive post --thread phone-chat`
def call_chat(limit=60, window=3_000_000):
    """The newest posts in the call page's chat thread, read from the end of the board."""
    try:
        with open(BOARD, "rb") as f:
            size = f.seek(0, 2); f.seek(max(0, size - window)); data = f.read()
    except OSError: return {"posts": []}
    out = []
    for ln in data.splitlines():
        if CALL_CHAT.encode() not in ln: continue
        try: d = json.loads(ln)
        except ValueError: continue
        if d.get("thread") == CALL_CHAT: out.append({k: d.get(k) for k in ("id", "at", "from", "text", "files")})
    return {"posts": out[-limit:]}

def usage_since(v, q):
    """/api/usage, whole or, with ?since=V&epoch=E from this run of the dash, only the files that changed after V (delta: true).
    ?brief=1: only what js/core/runout.js reads to say when the plans run out, for a page that shows just that. No files, and each plan's readings
    of the last 27 hours: the pace is that of the last 6 hours worked in a day, counted back from a reading up to half an hour old, and a wrong reading shows as one within 2."""
    if (q.get("brief") or [""])[0] == "1":
        t = time.time() - 27 * 3600; keep = ("name", "plan", "paused", "stop", "weekly", "resets", "read_at", "limits")
        return {"stop_pct": v.get("stop_pct"), "login_order": v.get("login_order"),
                "logins": [{**{k: l.get(k) for k in keep}, "series": [r for r in l.get("series") or [] if r[0] > t]} for l in v.get("logins") or []]}
    since, ep = (q.get("since") or [""])[0], (q.get("epoch") or [""])[0]
    if not since.isdigit() or ep != v.get("epoch"): return v
    n = int(since)
    return {**v, "delta": True, "files": {k: f for k, f in v["files"].items() if (f.get("v") or 0) > n}}


def packed_stream(chunks):
    """Chunks gzipped as one stream, each flushed so the browser has it whole when it arrives."""
    z = zlib.compressobj(5, zlib.DEFLATED, 31)
    for b in chunks: yield z.compress(b) + z.flush(zlib.Z_SYNC_FLUSH)
    yield z.flush()


def tail_lines(path, offset, last=0, upto=None):
    """Whole lines appended since byte `offset`, unparsed: the browser parses them, and the file is only ever read.
    last=N: only about the last N bytes, from the first line start in them, so a first load can draw before the rest arrives.
    upto=B: stop at byte B (a line start an earlier tail read gave), for fetching the older part behind it.
    Returns (end offset, lines, start offset)."""
    try:
        with open(path, "rb") as f:
            size = f.seek(0, 2)
            if offset > size: offset = 0
            if last and size - offset > last:
                f.seek(size - last - 1)
                lead = f.read(last + 1)
                nl = lead.find(b"\n")
                if nl >= 0: offset = size - last - 1 + nl + 1
            f.seek(offset)
            data = f.read() if upto is None else f.read(max(0, min(upto, size) - offset))
    except OSError:
        return offset, [], offset
    cut = data.rfind(b"\n") + 1  # a line still being appended waits for the next poll
    return offset + cut, [ln.decode("utf-8", "replace") for ln in data[:cut].splitlines() if ln.strip()], offset


def tail_steps(path, offset, step=1 << 22):
    """tail_lines, some 4 MB at a time, for a reader that goes over the lines once. The whole board read in one go (116 MB) held about 200 MB
    more than what was kept of it, and that stayed with the service (2026-12-31)."""
    n = step
    while True:
        end, lines, start = tail_lines(path, offset, upto=offset + n)
        try: size = os.stat(path).st_size
        except OSError: size = 0
        if end == start and start + n < size: n *= 2; continue   # one line longer than the step
        yield end, lines, start
        if end == start or end >= size: return
        offset, n = end, step


def _json_line(ln):
    try: json.loads(ln); return True
    except ValueError: return False


def tail_json(path, offset, last=0, upto=None, gz=False, step=1 << 20, line=None):
    """/api/board and /api/log's answer, '{"offset":..,"start":..,"items":[..]}', yielded a megabyte at a time (gzipped as it
    goes with gz=True); joined, the same bytes tail_lines gives. The whole board is 27 MB and every page load asks for all of
    it: built as one str, then its join, encoding and gzip, a request held ~5 copies at once, and concurrent loads left the
    dash at its 2 GB cap swapping and the machine out of memory (2026-11-15). Streamed, a request holds about one step.
    line: what each line is sent as (short_line, log_line); b"" leaves it out."""
    z = zlib.compressobj(5, zlib.DEFLATED, 31) if gz else None
    pack = (lambda b: z.compress(b)) if z else (lambda b: b)
    try:
        f = open(path, "rb")
    except OSError:
        yield pack(b'{"offset":%d,"start":%d,"items":[]}' % (offset, offset))
        if z: yield z.flush()
        return
    with f:
        size = f.seek(0, 2)
        if offset > size: offset = 0
        if last and size - offset > last:
            f.seek(size - last - 1)
            nl = f.read(last + 1).find(b"\n")
            if nl >= 0: offset = size - last - 1 + nl + 1
        end = size if upto is None else max(offset, min(upto, size))
        cut = end   # back to the last newline: a line still being appended waits for the next poll
        while cut > offset:
            back = max(offset, cut - 65536); f.seek(back); blk = f.read(cut - back)
            nl = blk.rfind(b"\n")
            if nl >= 0: cut = back + nl + 1; break
            cut = back
        yield pack(b'{"offset":%d,"start":%d,"items":[' % (cut, offset))
        f.seek(offset); pos, carry, first = offset, b"", True
        while pos < cut:
            buf = carry + f.read(min(step, cut - pos)); pos += len(buf) - len(carry)
            k = buf.rfind(b"\n") + 1 if pos < cut else len(buf)
            blk, carry = buf[:k], buf[k:]
            try: blk.decode("utf-8")
            except UnicodeDecodeError: blk = blk.decode("utf-8", "replace").encode()
            lines = [ln for ln in blk.splitlines() if ln.strip() and _json_line(ln)]   # one torn line (a write cut off by a full disk, h4 2026-11-24) must not break the whole answer
            if line: lines = [x for ln in lines if (x := line(ln))]
            if lines:
                yield pack((b"" if first else b",") + b",".join(lines)); first = False
        yield pack(b"]}")
        if z: yield z.flush()


OLD_PART = 8 << 20   # /api/old-parts: how much of the board or the log one part holds
OLD_TAG = re.compile(r"[0-9a-f]{40}")
OLD_LOCK = threading.Lock()

def old_dir(): return STATE / "old-parts"

def _part_tag(f, a, b):
    """The name of the bytes from a to b of the open file f: their hash, so a part that was edited (words taken out of the board) has another name."""
    h = hashlib.blake2b(digest_size=20)
    while a < b:
        blk = os.pread(f.fileno(), b - a, a)   # all of it in one go: after each read and each hash this waits for Python's lock, and by 1 MB at a time that made 0.2 s into 3.7 while a page was opening (2027-01-01). Moves nothing in f, so several can read at once
        if not blk: break
        h.update(blk); a += len(blk)
    return h.hexdigest()

SHORT_DAYS = 7   # posts older than this go to the page with only the start of their text; core/oldtext.js reads the rest when it is needed
SHORT_RULE = b"short 2 "   # another number when short_text changes: a browser keeps a part by its tag
SHORT_HEAD, SHORT_LINE = 300, 600   # its start, and the most of its last line
SHORT_WHOLE = {"person", "box", "hives", "h0", "h1", "autobox", "dash"}   # the person's own words, and the few that rules read across all chats
SHORT_ASK = re.compile(r"for you\W*:|needs the person:|`(?:yes(?:, standing)?|withdraw standing):|@person|approve|withdr[ae]w|\d{8}T\d{6}Z-|heavy: `|^\W*(?:decided|changed|yes|done):", re.I)   # lines the page looks for in every chat: what waits on the person, what was decided

def short_text(p):
    """What the page first gets of an old post's text: its start, the lines that say what the person is asked or was told, and its last line. None: all of it."""
    t = p.get("text")
    if not isinstance(t, str) or len(t) <= SHORT_HEAD + 60 or p.get("from") in SHORT_WHOLE or p.get("via") or p.get("relay_of") or p.get("relay_by"): return None
    if "```choose" in t or "My answers:" in t or "\u2713 Done" in t: return None
    cut = SHORT_HEAD; i, e = t.rfind("\n", 0, cut) + 1, t.find("\n", cut); e = len(t) if e < 0 else e
    if SHORT_ASK.search(t[i:e]): cut = e   # such a line is kept whole, the one the start ends in too
    rest = [ln for ln in t[cut:].split("\n") if ln.strip()]
    out = "\n".join([t[:cut], *(ln if SHORT_ASK.search(ln) else ln[:SHORT_LINE] for i, ln in enumerate(rest) if i == len(rest) - 1 or SHORT_ASK.search(ln))])
    return out if len(out) < len(t) - 60 else None

def short_line(ln):
    p = json.loads(ln); t = short_text(p) if isinstance(p, dict) else None
    return ln if t is None else json.dumps({**p, "text": t, "cut": 1}, ensure_ascii=False).encode("utf-8", "replace")

# What the log's old parts leave out: the page (web/js/core/store.js ingestLog and logRow) never reads it, and it was about 16 of the 34 MB each opening
# went through. test_old_parts.py holds these names against store.js: an event or field the page starts to read has to come off here first.
LOG_RULE = b"log 1 "   # another number when log_line changes
LOG_SKIP = {"wake_resumed", "warm_boot", "warm_dropped", "floor", "floor_idle", "slow_pass", "tidy-clean"}
LOG_DROP = ("slept", "slept_from", "boot", "pid", "proc", "was_dead", "cost", "shells", "bg")

def log_line(ln):
    p = json.loads(ln)
    if not isinstance(p, dict): return ln
    if p.get("event") in LOG_SKIP: return b""
    for k in LOG_DROP: p.pop(k, None)
    if p.get("event") == "paced": p.pop("why", None)
    if isinstance(p.get("out"), str): p["out"] = p["out"].rsplit("/", 1)[-1]   # the page takes the file's name only
    return json.dumps(p, ensure_ascii=False, separators=(",", ":")).encode("utf-8", "replace")

def _short_tag(tag, rule=SHORT_RULE): return hashlib.blake2b(rule + tag.encode(), digest_size=20).hexdigest()

def _part_old(f, a, b):
    """Whether the part's last post is older than SHORT_DAYS. False when it can't be read."""
    f.seek(max(a, b - (1 << 20))); ln = f.read(b - f.tell()).rstrip(b"\n").rpartition(b"\n")[2]
    try: return datetime.fromisoformat(json.loads(ln)["at"]).timestamp() < time.time() - SHORT_DAYS * 86400
    except (ValueError, KeyError, TypeError): return False

OLD_WORDS, OLD_WORDS_ONE = {}, threading.Lock()   # (the file, where its old parts end, word) -> ids, the last 60; one look through the file at a time

def old_words(path, words=(), thread=None, ids=()):
    """The old posts a page may hold only the start of. words: {word: the ids of those with it in the part left out}. thread, ids: {id: whole text} of a chat's,
    or of those. Reads the file through (60 MB: about 0.2 s) and keeps only the ids of words. Raises OSError when it can't be read."""
    if not os.path.exists(path): return {w.lower(): [] for w in words}   # a new Hive has no board yet
    with OLD_WORDS_ONE, open(path, "rb") as f:
        parts = [(a, b) for a, b, _ in _part_edges(f, f.seek(0, 2)) if _part_old(f, a, b)]
        if not words: return _old_find(f, parts, (), thread, set(ids))
        at = (str(path), os.fstat(f.fileno()).st_ino, parts[-1][1] if parts else 0); words = [w.lower() for w in words]
        if new := [w for w in words if (*at, w) not in OLD_WORDS]:
            got = _old_find(f, parts, new, None, set())
            for w in new: OLD_WORDS[(*at, w)] = got[w]
        out = {w: OLD_WORDS[(*at, w)] for w in words}
        for w in out: OLD_WORDS[(*at, w)] = OLD_WORDS.pop((*at, w))   # the newest last
        while len(OLD_WORDS) > 60: del OLD_WORDS[next(iter(OLD_WORDS))]
        return out

def _old_find(f, parts, words, thread, ids):
    found = {w: [] for w in words}
    esc = lambda s: {json.dumps(s, ensure_ascii=a).encode("utf-8", "replace")[1:-1].lower() for a in (True, False)}   # both ways a line may hold it
    keys = {b'"' + k + b'"' for k in esc(thread)} if thread is not None else set().union(*map(esc, words))
    if thread == "(none)" or any(ord(c) > 127 for w in words for c in w): keys = set()   # what the page calls a post with no thread; "\u00c9" and "\u00e9" are one letter to a search, but not here: every line is parsed
    for a, b in parts:
        f.seek(a); blk = f.read(b - a); low = blk.lower() if keys else b""
        if keys:
            at = set()
            for k in keys:
                i = low.find(k)
                while i >= 0:
                    s = blk.rfind(b"\n", 0, i) + 1; at.add(s); e = blk.find(b"\n", i); i = low.find(k, e) if e >= 0 else -1
            lines = (blk[s:blk.find(b"\n", s)] for s in sorted(at))
        elif ids: lines = (ln for ln in blk.split(b"\n") if ln[8:20].decode("ascii", "replace") in ids)   # {"id": "<12>", as every line begins
        else: lines = blk.split(b"\n")
        for ln in lines:
            try: p = json.loads(ln)
            except ValueError: continue
            if not isinstance(p, dict) or thread is not None and (p.get("thread") or "(none)") != thread or ids and p.get("id") not in ids: continue
            t = short_text(p)
            if t is None: continue
            if not words: found[p.get("id")] = p["text"]; continue
            whole, had = p["text"].lower(), t.lower()
            for w in words:
                if w in whole and w not in had: found[w].append(p.get("id"))
    return found

def _part_edges(f, end):
    """[start, end, None] of each whole part of the open file f (old_parts)."""
    out, a, k = [], 0, 1
    while k * OLD_PART < end:
        f.seek(k * OLD_PART - 1); b = f.tell(); k += 1   # from the byte before, so a line that starts right here begins the next part
        while blk := f.read(65536):
            nl = blk.find(b"\n")
            if nl >= 0: b += nl + 1; break
            b += len(blk)
        else: break   # no newline after it yet
        if b > end: break
        if b > a: out.append([a, b, None]); a = b
    return out

def old_parts(path, upto, short=False, log=False):
    """[[from, upto, tag], ...]: the whole 8 MB parts of an append-only file before byte `upto`. Each starts and ends at a line's start, at places
    that don't move as the file grows, so a browser that kept a part by its tag never asks for it again. The rest, from the last part's end, is
    read as ever (/api/board?from=). Every page load sent the whole board, 28 MB gzipped, until 2026-12-24. Read afresh each time (95 MB: about
    0.2 s, outside Python's lock); the packed copies of parts that are no longer in the file are deleted here.
    short: a part of posts all older than SHORT_DAYS is named for its short form (old_part gives that one). log: the file is the log, and every
    part has a short form (log_line)."""
    names = {}
    try:
        with open(path, "rb") as f:
            out = _part_edges(f, f.seek(0, 2))
            with concurrent.futures.ThreadPoolExecutor(4) as ex: tags = iter(list(ex.map(lambda p: _part_tag(f, *p[:2]), out)))
            for p in out:
                p[2] = next(tags); names[p[2]] = 1
                if (s := _short_tag(p[2], LOG_RULE if log else SHORT_RULE)) and (log or _part_old(f, *p[:2])):
                    names[s] = 1   # a page opened before this was built still asks for the whole form: both packed copies stay
                    if short: p[2] = s
    except OSError: return []
    keep = {f"{Path(path).stem}-{t}.gz" for t in names}
    for g in old_dir().glob(f"{Path(path).stem}-*.gz"):
        if g.name not in keep: g.unlink(missing_ok=True)
    return [p for p in out if p[1] <= upto]

def old_part(path, a, b, tag):
    """One part's answer (tail_json's, gzipped), packed once and kept in the state folder for the next browser. None when the file no longer
    holds what the tag names: the page then reads the plain way."""
    g = old_dir() / f"{Path(path).stem}-{tag}.gz"
    try: return g.read_bytes()
    except OSError: pass
    with OLD_LOCK:   # one at a time: a new browser asks for a dozen, and each is 8 MB to pack
        try: return g.read_bytes()
        except OSError: pass
        try:
            with open(path, "rb") as f:
                is_ = _part_tag(f, a, b); line = short_line if tag == _short_tag(is_) else log_line if tag == _short_tag(is_, LOG_RULE) else None
                if is_ != tag and not line: return None
        except OSError: return None
        body = b"".join(tail_json(path, a, upto=b, gz=True, line=line))
        try:
            g.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            t = g.with_suffix(".tmp"); fd = os.open(t, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "wb") as w: w.write(body)
            os.replace(t, g)
        except OSError: pass   # a full disk: the answer still goes out
        return body


EVENTS_LIFE = 240   # /api/events: seconds one stream lasts before the page opens the next (and admit() runs again)
EVENTS_MAX = 32     # open streams at once; past it /api/events answers 503 and the page falls back to its polls
EVENTS_LOCK, EVENTS_OPEN = threading.Lock(), [0]

# ---------- who may do what ----------
# One app, one list of capabilities, and every request is checked here on the server. The page only hides what's refused.
# No ~/.hive/web.json: the open loopback dash this has always been, with the switches it has always had (ROUTE_OPEN).
# With one: full rights rest only on the secret (local route); anything that looks forwarded is the outside route, which needs
# a signed Cloudflare Access token and gets only outside.can, read-only by default. A forwarding header can only ever lower
# what a request may do, and nobody gets the local route without the secret, so spoofing headers gains nothing.
CAPS = ("read", "post", "stop", "tier", "limits", "logins", "config", "modules", "plans", "secrets", "files")
# outside.people {email: "view", "limited" or "full"} in web.json: what each signed-in person may do from outside. Not listed: refused.
# "view" (read-only, thread 11281131e5a7): sees what limited sees and gets the prompt box, but every POST and every route that needs
# post or stop is refused with "read-only, not sent" (admit, below), so nothing they type or press reaches an agent.
# outside.sites {host: {access, people, names}}: a name with its own Access team, aud and list. A token counts only for its own
# host's team and aud, so one Cloudflare account's sign-in can't be used on another's name. Anything malformed refuses everyone.
LIMITED_CAN = ("read", "post", "stop")
LEVELS = ("view", "limited", "full")
VIEW_REFUSED = "read-only, not sent"
LIMITED_FILES = STATE / "limited-files"  # this file present: limited sign-ins here may also read the Knowledge page. Off unless a Hive has decided to, since limited people differ per install.
FULL_FOR_S = 3600  # full rights need an Access token issued this recently; after that the same session is limited until they sign in again,
FULL_IDLE_S = 30 * 86400  # unless it stays in use: a full session that sees the person's own input (X-Hive-Active, or a POST) at least this often stays full. 30 days, so in practice the Access session decides (the person asked to stay signed in for good, thread 11281131e5a7)
FULL_KEEP = STATE / "full-active.json"  # {sha256 of email|iat|aud: last input}, so a dash restart doesn't drop a busy person to limited
OPEN_CAN = ("read", "stop", "tier", "limits")
WEB = STATE / "web.json"
INSTALLED = HOME / ".hive-installed"
FORWARDED = ("cf-ray", "cf-connecting-ip", "cf-access-jwt-assertion", "cf-ipcountry", "cf-visitor", "cdn-loop", "x-forwarded-for",
             "x-forwarded-host", "x-forwarded-proto", "x-real-ip", "forwarded", "via", "true-client-ip")
GET_CAP = {"/api/call-chat": "post", "/api/live": "read", "/api/events": "read", "/api/drafts": "read", "/api/ran": "read", "/api/away": "read", "/api/board": "read", "/api/log": "read", "/api/usage": "read", "/api/work-tiers": "read", "/api/jobs": "read", "/api/machine-usage": "read", "/api/machines": "read", "/api/agent": "read", "/api/agent-work": "read", "/api/agent-input": "read", "/api/agent-diff": "read", "/api/ledger": "read",
           "/api/projects": "read", "/api/agent-costs": "read", "/api/subagents": "read", "/api/thread-names": "read", "/api/thread-meta": "read", "/api/shown": "read", "/api/thread-status": "read", "/api/thread-shown": "read", "/api/foci": "read", "/api/agent-status": "read", "/api/thread-find": "read", "/json": "read", "/api/target": "read", "/api/inbox": "read", "/api/delivered": "read", "/api/signed": "read",
           "/api/config": "config", "/api/export": "config", "/api/project-job": "config", "/api/project-job/file": "config", "/api/modules": "modules", "/api/connectors": "modules", "/api/shops": "logins", "/api/mcp-url": "modules", "/api/mcp-try": "modules", "/api/voice": "modules", "/api/slack-door": "modules", "/api/signin": "logins", "/api/plans": "plans", "/api/secrets": "secrets",
           "/api/settings": "config", "/api/ntfy": "config", "/api/webpush": "config", "/api/phone-tailnet": "config", "/api/share-funnel": "config", "/api/update": "config", "/api/signin-codex": "logins", "/api/buy": "logins", "/api/orders": "logins", "/api/accounts": "logins", "/api/design": "logins", "/api/shop-signin": "logins", "/api/shop-signin/frame": "logins", "/api/own-login": "logins", "/api/brand/logo": "read",
           "/api/guide": "files", "/api/kb/home": "files", "/api/kb/open": "files", "/api/kb/search": "files", "/api/kb/raw": "files", "/api/kb/download": "files", "/api/kb/map": "files", "/api/kb/history": "files", "/api/kb/wipe": "files", "/api/kb/copies": "files", "/api/progress": "read", "/api/checklist": "read", "/api/goals": "read", "/api/box-sent": "post", "/api/share-preview": "read", "/api/approvals": "read", "/api/feedback-drafts": "read", "/api/mail": "files", "/api/docs": "files", "/api/docs/doc": "files", "/api/docs/page": "files", "/api/write": "files", "/api/write/find": "files", "/api/write/open": "files", "/api/write/version": "files", "/api/write/compare": "files", "/api/write/page": "files", "/api/write/pdf": "files", "/api/cad/projects": "files", "/api/cad/designs": "files", "/api/cad/file": "files", "/api/cad/thumb": "files", "/api/cad/pcb": "files", "/api/cad/state": "files", "/api/cad/history": "files", "/api/cad/sch": "files", "/api/cad/svg": "files", "/api/cad/checks": "files", "/api/cad/glb": "files", "/api/cad/model3d": "files", "/api/cad/bin": "files", "/api/cad/layout": "files", "/api/cad/series": "files", "/api/cad/diff": "files", "/api/cad/gerbers": "files", "/api/cad/gercheck": "files"}
POST_CAP = {"/api/webpush": "config", "/api/share-build": "read", "/api/share-page-build": "read", "/api/kill": "stop", "/api/kb/wipe": "files", "/api/kb/putback": "files", "/api/docs/notes": "files", "/api/cad/notes": "files", "/api/write": "files", "/api/approval": "stop", "/api/tier": "tier", "/api/work-tiers": "tier", "/api/agent-model": "post", "/api/agent-effort": "post", "/api/login-pause": "limits", "/api/login-limit": "limits", "/api/login-order": "limits", "/api/provider-limit": "limits",
            "/api/post": "post", "/api/side-ask": "post", "/api/door": "post", "/api/thread-meta": "post", "/api/shown": "post", "/api/loadtime": "post", "/api/inklog": "post", "/api/page-error": "post", "/api/opened": "post", "/api/checklist": "post", "/api/guide": "post", "/api/focus": "post", "/api/feedback": "post", "/api/feedback-draft-done": "post", "/api/issue-link": "post", "/api/update": "config", "/api/share-copy": "config", "/api/share-pack": "config", "/api/draft": "config", "/api/import": "config", "/api/project-job": "config", "/api/upload": "post", "/api/inbox-read": "post", "/api/ntfy": "config", "/api/config": "config", "/api/default-model": "config", "/api/starter": "config",
            "/api/module": "modules", "/api/mcp-url": "modules", "/api/mcp-try": "modules", "/api/voice": "modules", "/api/signin": "logins", "/api/signin/code": "logins", "/api/signin/cancel": "logins", "/api/plan": "plans", "/api/kb/save": "plans", "/api/secret": "secrets", "/api/slack-door": "modules",
            "/api/signin-codex": "logins", "/api/buy": "logins", "/api/account-key": "logins", "/api/design": "logins", "/api/shop-signin": "logins", "/api/own-login": "logins", "/api/orders/cart": "logins", "/api/orders/off": "logins", "/api/brand": "config", "/api/brand/logo": "config"}
LOCAL_ONLY = {"/api/access", "/api/settings", "/api/import", "/api/mcp-url", "/api/share-copy", "/api/share-pack", "/api/draft", "/api/phone-tailnet", "/api/share-funnel"}  # who may do what is never changed from outside, whatever outside.can says

GET_CAP["/api/tip"] = "read"
GET_CAP["/api/orders/file"] = "logins"   # a packed order's own files (CartRun.file), checked again in do_GET
GET_CAP["/api/old-parts"] = "read"
GET_CAP["/api/old-text"] = GET_CAP["/api/old-words"] = "read"   # the board's own words, as /api/board
GET_CAP["/api/sheets"] = "read"   # SheetIndex: the whiteboards here, for the Hive Board iPad app
POST_CAP["/api/tip-dismiss"] = "post"
POST_CAP["/api/away-dismiss"] = "post"
GET_CAP["/api/away-banner"] = "read"
GET_CAP["/api/recap"] = "read"
GET_CAP["/api/told"] = "config"   # told_now: the rules a chat's agents were given. Lines of their memory list are in it, so the owner's sign-in only
GET_CAP["/api/apps"] = POST_CAP["/api/apps"] = "config"   # E456: the connected apps switch: and a full sign-in, never an agent (apps_may)
GET_CAP["/api/share-links"] = "read"; POST_CAP["/api/share-link"] = POST_CAP["/api/share-unlink"] = POST_CAP["/api/share-update"] = "post"   # share_links.py
GET_CAP["/api/files/list"] = GET_CAP["/api/files/get"] = GET_CAP["/api/files/zip"] = "files"   # the Files page (files_list, files_get): and a full sign-in, checked in do_GET
GET_CAP["/api/outbox"] = GET_CAP["/api/outbox/file"] = POST_CAP["/api/outbox"] = "files"   # the Outbox page (outbox.py): the owner's, like Mail
PIANO_PY = HOME / "modules/piano/piano.py"; _PIANO = {}   # piano: the piano teacher at /piano/ (modules/piano has the page, its calls and its own size limits). No module, no page
def piano_mod():   # piano: read again when it changes
    k = PIANO_PY.stat().st_mtime_ns; c = _PIANO
    if c.get("k") != k: spec = importlib.util.spec_from_file_location("piano_view", PIANO_PY); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); c.update(k=k, m=m)
    return c["m"]

_DOCS = []
_OUTBOX = []
def outbox_mod():
    """outbox.py, loaded once: the Outbox page's view, thumbnails, Reject and Auto off (all through hive-out)."""
    if not _OUTBOX:
        spec = importlib.util.spec_from_file_location("h2_outbox", Path(__file__).resolve().with_name("outbox.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); _OUTBOX.append(m)
    return _OUTBOX[0]


def docs_mod():
    """docs.py, loaded once: the Documents page's list, pages and notes."""
    if not _DOCS:
        spec = importlib.util.spec_from_file_location("h2_docs", Path(__file__).resolve().with_name("docs.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); m.S.ALLOWED = kb_parts_ok; _DOCS.append(m)
    return _DOCS[0]


_CAD = []
def cad_mod():
    """cad.py, loaded once: KiCad boards and schematics drawn by kicad-cli, with the index the side panel's viewer clicks on."""
    if not _CAD:
        spec = importlib.util.spec_from_file_location("h2_cad", Path(__file__).resolve().with_name("cad.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); m.S.ALLOWED = kb_parts_ok; _CAD.append(m)
    return _CAD[0]


CAD_SVG_MAX = 8 << 20    # its text is searched for secrets before it is sent, close to a second at this size
_DESIGNS = []
def designs_mod():
    """designs.py, loaded once: a KiCad design's newest state, its revisions from git, and any past one written out for cad.py to draw."""
    if not _DESIGNS:
        spec = importlib.util.spec_from_file_location("designs", Path(__file__).resolve().with_name("designs.py")); m = importlib.util.module_from_spec(spec); sys.modules["designs"] = m; spec.loader.exec_module(m); m.ALLOWED = m.S.ALLOWED = kb_parts_ok; _DESIGNS.append(m)
    return _DESIGNS[0]


_DESIGNLIST, _DESIGNLIST_L = [], threading.Lock()
def designlist_mod():
    """designlist.py, loaded once: every project's designs at their newest version, and the answers to GET /api/cad/*."""
    with _DESIGNLIST_L:
        if not _DESIGNLIST:
            designs_mod()   # the one copy both use
            spec = importlib.util.spec_from_file_location("h2_designlist", Path(__file__).resolve().with_name("designlist.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); _DESIGNLIST.append(m)
    return _DESIGNLIST[0]


def cad_notes(d):
    """The comments on a design, for the viewer. A page's own word for who writes, for "fixed" and for the revision isn't taken:
    it is the person here, and designs.py says which revision "rev" (or what is newest) is. A design git can't answer for still takes comments."""
    d = {k: v for k, v in d.items() if k not in ("by", "fixed", "on")}; doc = str(d.get("doc") or ""); f = None; late = False
    if doc.startswith("file:"): doc = "path:files/" + doc[5:]   # a file in a post, as a page opened before now names it
    ref = str(d.get("ref") or "")
    if doc.startswith("path:"):   # one name for all copies of a design (designlist.doc_of), so a comment made on one is there on each
        if not kb_parts_ok(doc[5:].strip("/").split("/")): raise ValueError("no such design")
        L = designlist_mod(); d["doc"] = L.notes_doc(doc[5:], cad_mod())
        try: f = None if doc.startswith("path:files/") else L.find({"path": doc[5:], "ref": ref}.get, kb_parts_ok, kb_path)[1]   # a file in a post has no revisions
        except (KeyError, ValueError): pass
    if f and d.get("do") in ("add", "reply"):
        try: d["on"] = designs_mod().mark(f, str(d.get("rev") or ""), ref)
        except designs_mod().Busy: late = True   # git is slow just now: the words are kept at once, and the revision when it answers
        except Exception: pass
    r = cad_mod().notes_do(d)
    if late:
        n = r["notes"][-1] if d["do"] == "add" else next(n for n in r["notes"] if n["id"] == d["id"]); x = n if d["do"] == "add" else n["replies"][-1]
        threading.Thread(target=designs_mod().mark_late, args=(f, cad_mod(), {"doc": d["doc"], "id": n["id"], **({} if x is n else {"reply": x["id"]})}, x["t"], str(d.get("rev") or ""), ref), daemon=True).start()
    if f:
        try: r = {**r, "notes": designs_mod().named(f, r["notes"], ref)}
        except Exception: pass
        if d.get("do") == "list":
            try: r = {**r, "chat": designlist_mod().chat_of(doc[5:])}   # where they go from a page that knows no chat
            except Exception: pass
    return r


_WRITING = []
def writing_mod():
    """The library module's writing.py, loaded once: the person's own Markdown and LaTeX documents, with versions (Documents, k3424).
    None when the library module isn't installed here; the Documents page then lists only the library's PDFs."""
    if not _WRITING:
        f = HOME / "modules" / "library" / "writing.py"
        if not f.is_file(): return None
        spec = importlib.util.spec_from_file_location("h2_writing", f); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); _WRITING.append(m)
    return _WRITING[0]


def write_open(rel):
    """A document to edit: its text, base and versions, the conversation it is worked in, and its last build when there is one."""
    w = writing_mod(); d = w.open_doc(rel); d["thread"] = "write-" + w.key_of(d["path"])
    try: _pdf, meta = w.built_pdf(d["path"]); d["built"] = {"t": meta["t"], "pages": meta.get("pages") or 0, "fresh": meta.get("sha") == d["base"]}
    except KeyError: d["built"] = None
    return d


def write_do(d):
    """POST /api/write: one change to the person's documents. do: create, add, drop, save, keep, build."""
    w = writing_mod(); do = d.get("do"); rel = str(d.get("path") or "")
    if do == "create": return w.create(d.get("folder"), d.get("name"), d.get("kind"))
    if do == "add": return w.add(rel)
    if do == "drop": return w.drop(rel)
    if do == "save": return w.save(rel, d.get("text"), str(d.get("base") or ""), "you", fresh=d.get("fresh") is True)
    if do == "keep": return w.keep(rel, int(d.get("n")), d.get("name"))
    if do == "build":
        r = w.build(rel)
        if r.get("ok"): _pdf, meta = w.built_pdf(rel); r["built"] = {"t": meta["t"], "pages": meta.get("pages") or 0, "fresh": True}
        return r
    raise ValueError("unknown change")


def word_shell(key="word_shell"):
    """The root-run word shell's origins (projects/word-shell/DESIGN.md): config.json word_shell, one origin or a list (its own name
    and its tailnet port). Unset = off. Any malformed entry turns it all off. The dash only tells the shell which thread is open.
    word_card (same shape): the origins of root's approval card (projects/word-shell/ONE-APP.md). Set it only once root serves /confirm there:
    while it is set, a yes: line's Send opens that card."""
    v = (jload(HOME / "core" / "config.json", {}) or {}).get(key)
    v = [v] if isinstance(v, str) else v
    if not isinstance(v, list) or not v or len(v) > 4: return None
    ok = all(isinstance(o, str) and re.fullmatch(r"https://[a-z0-9-]+(\.[a-z0-9-]+)*(:[0-9]{1,5})?", o) for o in v)
    return list(dict.fromkeys(v)) if ok else None
def box_sent(seq, home=None):
    """What became of the root box's send number seq (ui/rootbox.js): {"id"} once core/word_outbox.py posted it, {"why"} if it was skipped,
    {} while it waits. Read from word_outbox's own acks and skipped files, the last 256 lines of each."""
    d = (home or HOME) / ".hive" / "word-shell"
    for name, key in (("acks.jsonl", "id"), ("skipped.jsonl", "why")):
        try:
            with open(d / name, "rb") as f:
                f.seek(0, 2); f.seek(max(0, f.tell() - 65536)); lines = f.read().decode("utf-8", "replace").splitlines()[-256:]
        except OSError: continue
        for l in reversed(lines):
            try: r = json.loads(l)
            except ValueError: continue
            if isinstance(r, dict) and str(r.get("seq")) == str(seq) and isinstance(r.get(key), str):
                v = r[key]
                if key == "id" and re.fullmatch(r"[0-9a-f]{6,20}", v): return {"id": v}
                if key == "why": return {"why": v[:300]}
    return {}


DOOR_ROUTE = re.compile(r"/api/[a-z][a-z-]{0,30}")


def doors():
    """config.json "doors": local services a project page in the preview may reach, each {port, page, secret, get, post, people}.
    "people" (optional) is a file of emails, one a line, written by the service: an outside sign-in must be one of them, so a second full person here doesn't get the first one's service.
    A door is one page (a project path) and a fixed list of that service's routes on 127.0.0.1; anything malformed is no door.
    The page itself stays in the sandboxed frame: it asks this page by postMessage, and this page calls POST /api/door."""
    out = {}
    v = (jload(HOME / "core" / "config.json", {}) or {}).get("doors")
    for name, x in (v.items() if isinstance(v, dict) else ()):
        if not (isinstance(name, str) and re.fullmatch(r"[a-z][a-z0-9-]{0,30}", name) and isinstance(x, dict)): continue
        port, page, sec, ppl = x.get("port"), x.get("page"), x.get("secret"), x.get("people")
        routes = {k: [r for r in x.get(k) or () if isinstance(r, str) and DOOR_ROUTE.fullmatch(r)] if isinstance(x.get(k), list) else [] for k in ("get", "post")}
        if not (isinstance(port, int) and not isinstance(port, bool) and 1024 <= port <= 65535 and isinstance(page, str) and re.fullmatch(r"[A-Za-z0-9_./-]{1,200}\.html", page) and ".." not in page
                and isinstance(sec, str) and sec.startswith("~/") and ".." not in sec and (ppl is None or (isinstance(ppl, str) and ppl.startswith("~/") and ".." not in ppl))): continue
        out[name] = {"port": port, "page": page, "secret": HOME / sec[2:], "people": HOME / ppl[2:] if ppl else None, **routes}
    return out


def door_people(door):
    """The emails a door is for (lower case), or None when the door doesn't name any. An unreadable file is nobody."""
    if not door.get("people"): return None
    try: return {ln.strip().lower() for ln in door["people"].read_text().splitlines() if ln.strip()}
    except OSError: return set()


def door_for(name, route, email):
    """May this sign-in use (and be told about) this door? A local session always; an outside one only if the door's people file, when it has one, lists its email."""
    door = doors().get(name) if isinstance(name, str) else None
    if not door: return False
    ppl = door_people(door)
    return route == "local" or ppl is None or (bool(email) and email in ppl)


def door_call(name, path, body=None, timeout=45):
    """One call through a door: GET path, or POST it with body (a dict). Returns the service's JSON bytes. KeyError: no such door or route.
    The secret is read from a file only this user can read (mode 600), and sent only to this user's own listener on 127.0.0.1."""
    import http.client, urllib.request, urllib.error
    door = doors().get(name) if isinstance(name, str) else None
    if not door or not isinstance(path, str) or path not in door["get" if body is None else "post"]: raise KeyError(name)
    if body is not None and not isinstance(body, dict): raise ValueError("a door takes a JSON object")
    f = door["secret"]
    try: st = f.stat()
    except OSError: raise ValueError("the door's secret file is missing")
    if f.is_symlink() or st.st_uid != os.getuid() or st.st_mode & 0o077: raise ValueError("the door's secret file must be this user's own, mode 600")
    want = "0100007F:%04X" % door["port"]
    rows = [ln.split() for ln in Path("/proc/net/tcp").read_text().splitlines()[1:]]
    if not any(r[1] == want and r[3] == "0A" and int(r[7]) == os.getuid() for r in rows): raise ValueError("the service behind this door isn't running")
    hd = {"X-Hive-Door": f.read_text().strip()}
    data = None
    if body is not None: data = json.dumps(body).encode(); hd["Content-Type"] = "application/json"
    req = urllib.request.Request(f"http://127.0.0.1:{door['port']}{path}", data=data, headers=hd, method="GET" if body is None else "POST")
    class Stay(urllib.request.HTTPRedirectHandler):   # never follow a redirect: urllib would carry the secret header to wherever it points
        def redirect_request(self, *a, **k): return None
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({}), Stay).open(req, timeout=timeout) as r: out = r.read(4 * 2**20)
    except urllib.error.HTTPError as e: raise ValueError(f"the service answered {e.code}")
    except (http.client.HTTPException, OSError): raise ValueError("the service behind this door didn't answer")
    json.loads(out)   # only JSON goes back to the page
    return out


def web_cfg():
    """~/.hive/web.json, or None if there isn't one and this isn't an installed Hive (Hive's open dash). A file that can't be read,
    or one missing where install has run (it writes the marker last, after making the file), is {"broken": True}, which
    refuses everything: a typo or a deleted file must not fall back to the open dash."""
    try: v = json.loads(WEB.read_text())
    except FileNotFoundError: return {"broken": True} if INSTALLED.exists() else None
    except (OSError, ValueError): return {"broken": True}
    return v if isinstance(v, dict) and v.get("secret") else {"broken": True}


def session_value(web):
    """The cookie: derived from the secret, so it survives a restart and a new secret ends every session."""
    return hmac.new(str(web["secret"]).encode(), b"session", hashlib.sha256).hexdigest()


def proof_value(web, port, nonce):
    """What the desktop app asks for before it sends the key (GET /api/proof?n=...): shows that this server holds the secret without
    anyone sending it. Tied to the port, so an answer passed on from a Hive on another port doesn't fit, and to the word "proof",
    so it can never be the session cookie's value."""
    return hmac.new(str(web["secret"]).encode(), f"proof:{port}:{nonce}".encode(), hashlib.sha256).hexdigest()


SIGNED_OUT = "this sign-in has ended: run hive open"
def cookie_name(port): return f"app_session_{port}"  # cookies ignore ports, so two installs on one machine mustn't share a name


def has_session(cookies, web, port):
    want = f"{cookie_name(port)}={session_value(web)}"
    return any(hmac.compare_digest(c.strip().encode(), want.encode()) for c in (cookies or "").split(";"))


def site_key(host):
    """A name as outside.sites compares it: a hand-written "A.example. " is the site a.example, not a miss that falls through."""
    return str(host or "").strip().lower().rstrip(".")


def outside_hosts(out):
    """Every outside name: outside.hosts (which share the top-level profile) and the keys of outside.sites."""
    sites = out.get("sites") if isinstance(out.get("sites"), dict) else {}
    return {str(h).lower() for h in out.get("hosts") or []} | {site_key(h) for h in sites}


REFUSE_ALL = {"access": {}, "people": {}}  # no team or aud, so verify_access refuses every token


def profile_for(out, host):
    """The access profile (access, people, names) for one outside Host. A name in outside.sites gets only its own entry, never
    the top-level one. Hosts not in sites (outside.hosts, or a forwarded request to a local address) get the top-level profile,
    as before sites existed. Only Host chooses: X-Forwarded-Host can be sent by anyone. Fails closed on a hand-edited file: sites
    present but not a dict, an entry that isn't a dict, one name written twice, or an entry with no people all refuse everyone,
    since person_can lets in anyone Access passed when a profile has no people."""
    if "sites" not in out: return out
    if not isinstance(out["sites"], dict): return REFUSE_ALL
    found = [v for k, v in out["sites"].items() if site_key(k) == site_key(host)]
    if not found: return out
    site = found[0] if len(found) == 1 else None
    return site if isinstance(site, dict) and isinstance(site.get("people"), dict) and site["people"] else REFUSE_ALL


def route_of(headers, peer, port, web):
    """"local", "outside" or "refused". headers: lowercased names. Host is checked for DNS rebinding: a page on evil.example
    that rebinds to 127.0.0.1 still sends its own Host. Loopback alone proves nothing, since a tunnel connects over loopback.
    peer "unix": this came through outside.socket, so it's outside whatever it says, and only for an outside name."""
    host = (headers.get("host") or "").lower()
    outside = outside_hosts(web.get("outside") or {})
    if peer == "unix": return "outside" if host in outside else "refused"
    if host and host == tailnet_host(web): return "tailnet" if peer in ("127.0.0.1", "::1") else "refused"   # tailscale serve on :8446; admit checks who
    if host not in {f"127.0.0.1:{port}", f"localhost:{port}", f"[::1]:{port}"} | outside: return "refused"
    if host in outside or peer not in ("127.0.0.1", "::1") or any(h in headers for h in FORWARDED):
        # With outside.socket the tunnel comes only through that socket. Another account can bind the TCP port while the dash
        # restarts and catch a token the tunnel sends there, so a token on TCP proves nothing and is never looked at.
        return "refused" if (web.get("outside") or {}).get("socket") else "outside"
    return "local"


def tailnet_host(web):
    """web.json tailnet.host: the name and port tailscale serve answers on for the dash (as the word shell frames it). Lowercase, with the port."""
    t = web.get("tailnet") if isinstance(web.get("tailnet"), dict) else {}
    h = str(t.get("host") or "").strip().lower()
    return h if re.fullmatch(r"[a-z0-9-]+(\.[a-z0-9-]+)+:[0-9]{1,5}", h) else None


_QR = {}


def phone_qr(web):
    """E122: the address a phone can actually reach, for the QR code in Settings › This device. The outside address if one is
    set (outside.hosts, then the names in outside.sites), else the tailnet name tailscale serve answers on; None when neither is.
    {"url", "via": "outside"|"tailnet", "qr": rows of "0"/"1"}. It only reads web.json: it opens nothing (hard limit 5)."""
    out = web.get("outside") if isinstance(web.get("outside"), dict) else {}
    sites = out.get("sites") if isinstance(out.get("sites"), dict) else {}
    names = [str(h).strip().lower().rstrip(".") for h in (out.get("hosts") or []) if isinstance(h, str)] + [site_key(k) for k in sites]
    name = next((n for n in names if re.fullmatch(r"[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]{1,5})?", n)), None)
    url, via = (f"https://{name}/", "outside") if name else (f"https://{tailnet_host(web)}/", "tailnet") if tailnet_host(web) else (None, None)
    if not url: return None
    if url not in _QR:
        spec = importlib.util.spec_from_file_location("h2_qr", Path(__file__).resolve().with_name("qr.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
        _QR.clear(); _QR[url] = m.matrix(url)
    return {"url": url, "via": via, "qr": _QR[url]}


TS_SOCK = os.environ.get("HIVE_TS_SOCK") or "/run/tailscale/tailscaled.sock"   # the variable only the tests set
_whois = {}


def ts_get(path):
    """One read from tailscaled's local API over its socket, as a dict. Raises OSError or ValueError when it can't be had."""
    import http.client
    class C(http.client.HTTPConnection):
        def connect(self): self.sock = socket.socket(socket.AF_UNIX); self.sock.settimeout(3); self.sock.connect(TS_SOCK)
    c = C("local-tailscaled.sock", timeout=3)
    try:
        c.request("GET", "/localapi/v0/" + path, headers={"Sec-Tailscale": "localapi"}); r = c.getresponse(); raw = r.read()
        d = json.loads(raw or b"{}") if r.status == 200 else {}
    except http.client.HTTPException as e: raise OSError(str(e)) from None
    finally: c.close()
    return d if isinstance(d, dict) else {}


def ts_whois(ip, now=None):
    """(stable node id, login) tailscaled gives for a tailnet address, or None. Asked over its local socket; kept a minute."""
    now = now or time.time(); hit = _whois.get(ip)
    if hit and now - hit[0] < 60: return hit[1]
    out = None
    try:
        d = ts_get("whois?addr=" + urllib.parse.quote(f"[{ip}]:1" if ":" in ip else f"{ip}:1"))
        node, login = (d.get("Node") or {}).get("StableID"), (d.get("UserProfile") or {}).get("LoginName")
        if isinstance(node, str) and node: out = (node, str(login or "").strip().lower())
    except (OSError, ValueError): out = None
    _whois[ip] = (now, out); return out


def tailnet_person(headers, uid, web, whois=None):
    """The login on the tailnet route, or None. Three things, none of them a header a local account can send:
    the connection's other end is root (tailscale serve; another account connecting to the port isn't), there is exactly one
    X-Forwarded-For address, which serve sets, and tailscaled says that address is a device in web.json tailnet.nodes (stable node
    ids: the person's own devices, never the machine, whose own traffic tailscaled also puts under the person's login)."""
    t = web.get("tailnet") if isinstance(web.get("tailnet"), dict) else {}
    nodes = {n for n in t.get("nodes") or [] if isinstance(n, str) and n} if isinstance(t.get("nodes"), list) else set()
    if uid != 0 or not nodes: return None
    xff = [v for k, v in (headers.items() if isinstance(headers, dict) else headers) if k.lower() == "x-forwarded-for"]   # every copy, so a doubled header is seen
    ip = xff[0].strip() if len(xff) == 1 and "," not in xff[0] else ""
    try: ipaddress.ip_address(ip)
    except ValueError: return None
    w = (whois or ts_whois)(ip)
    if not w or w[0] not in nodes: return None
    return w[1] or "tailnet device"


TS_PORT = 8446   # the port the shown command serves on: a browser leaves :443 out of Host, so tailnet_host needs another one, and Funnel can't use this one


def app_sockets(web):
    """This app's own Unix sockets (web.json outside), which a serve command could name in place of its port."""
    out = web.get("outside") if isinstance(web, dict) and isinstance(web.get("outside"), dict) else {}
    return [os.path.expanduser(s) for s in (out.get("socket"), out.get("tunnel_socket")) if isinstance(s, str) and s]


def host_family(home=None, etc="/etc/wsl.conf", kernel="/proc/sys/kernel/osrelease", lima=("/usr/local/bin/lima-guestagent", "/mnt/lima-cidata")):
    """"windows" or "mac" when this Hive runs in the Linux system our installer made there (~/.hive-host, or the signs of one from before that file:
    our wsl.conf keeps Windows programs out; only our Mac install uses Lima), else "". Somebody's own WSL is a plain Linux here: they have its terminal."""
    def read(p):
        try: return Path(p).read_text(errors="replace")[:4000]
        except OSError: return ""
    mark = read(Path(home or HOME) / ".hive-host").strip()
    if mark in ("windows", "mac"): return mark
    if "microsoft" in read(kernel).lower() and re.search(r"(?m)^enabled=false$", read(etc)): return "windows"
    return "mac" if any(os.path.exists(p) for p in lima) else ""


# how the owner runs a command as root in that Linux system, from the computer itself: `hive shell` opens it as the Hive's user, who has no sudo
AS_ROOT = {"windows": "wsl -d Hive -u root -- ", "mac": "LIMA_HOME=~/.hive/lima ~/.hive/lima-dist/bin/limactl shell --workdir / hive sudo "}


def on_host(v, place=None):
    """E465: a Tailscale answer for Settings (tailnet_view, or share_funnel's Door) with its commands as they are typed on a Windows or Mac computer,
    `place`, and in state "none" the two commands that put Tailscale where this app looks for it. On plain Linux the answer is left as it is."""
    place = host_family() if place is None else place; root = AS_ROOT.get(place)
    if not root: return v
    typed = lambda c: root + c[5:] if isinstance(c, str) and c.startswith("sudo ") else c
    out = {**v, "place": place, **{k: typed(v[k]) for k in ("cmd", "off") if k in v}}
    if v.get("warn"): out["warn"] = {**v["warn"], "off": typed(v["warn"].get("off"))}
    if v.get("state") == "none":
        q = '"' if place == "windows" else "'"
        out["setup"] = [f"{root}sh -c {q}curl -fsSL https://tailscale.com/install.sh | sh{q}", root + "tailscale up"]
    return out


def tailnet_view(port, web, get=None):
    """E454, Settings › Open on your phone: where the Tailscale setup stands, read from tailscaled. It opens nothing: the owner runs `cmd` themselves.
    state: "none" (tailscaled isn't here, or isn't signed in), "tagged" (signed in as a tag, so nobody's own devices can be told), "public" (the
    address is on Funnel, open to the internet), "serve" (nothing answers for this port yet), "pick" (it answers; no device is let in), "on".
    devices: the owner's own other devices (same Tailscale user as this machine; never a tagged or shared one, nor this machine)."""
    get = get or ts_get
    try: st = get("status")
    except (OSError, ValueError): st = {}
    me = st.get("Self") if isinstance(st.get("Self"), dict) else {}
    out = {"state": "none", "cmd": f"sudo tailscale serve --bg --https={TS_PORT} http://127.0.0.1:{port}", "host": tailnet_host(web), "devices": []}
    if st.get("BackendState") != "Running" or not me.get("UserID"): return out
    if me.get("Tags"): return {**out, "state": "tagged"}
    try: sv = get("serve-config")
    except (OSError, ValueError): sv = {}
    bad = SHARE_FUNNEL.exposed(sv, port, app_sockets(web))   # any public address that leads to this app, however it is written (E461)
    if bad: return {**out, "state": "public", "host": bad["host"] or out["host"], "off": SHARE_FUNNEL.off_cmd(bad, SHARE_FUNNEL.leads(sv))}
    mine, served = str(me.get("DNSName") or "").rstrip(".").lower(), []
    for hp, v in sorted((sv.get("Web") or {}).items()):
        to = (((v or {}).get("Handlers") or {}).get("/") or {}).get("Proxy")
        if str(to or "").rstrip("/") in (f"http://127.0.0.1:{port}", f"http://localhost:{port}") and hp.lower().rpartition(":")[0] == mine and not hp.endswith(":443"): served.append(hp.lower())
    saved = out["host"]; host = saved if saved in served or not served else served[0]
    if host:
        pt = host.rpartition(":")[2]; out.update(host=host, off=f"sudo tailscale serve --https={pt} off", lost=not served)   # lost: saved here, but Tailscale no longer passes it on
        if not served: out["cmd"] = f"sudo tailscale serve --bg --https={pt} http://127.0.0.1:{port}"
    if host and any(on and str(k).lower() == host for k, on in (sv.get("AllowFunnel") or {}).items()): return {**out, "state": "public"}
    if not host: return {**out, "state": "serve"}
    t = web.get("tailnet") if isinstance(web.get("tailnet"), dict) else {}
    on = {n for n in t.get("nodes") or [] if isinstance(n, str)} if isinstance(t.get("nodes"), list) and saved else set()
    for p in (st.get("Peer") or {}).values():
        if not isinstance(p, dict) or not isinstance(p.get("ID"), str) or p.get("UserID") != me["UserID"] or p.get("Tags") or p.get("ShareeNode") or p["ID"] == me.get("ID"): continue
        out["devices"].append({"id": p["ID"], "name": str(p.get("DNSName") or "").split(".")[0] or str(p.get("HostName") or "")[:60], "os": str(p.get("OS") or "")[:20], "on": p["ID"] in on})
    out["devices"].sort(key=lambda d: (d["os"].lower() not in ("ios", "android"), d["name"].lower()))   # phones first
    return {**out, "state": "on" if on and host == saved else "pick"}


def set_tailnet(d, port, get=None):
    """Which of the owner's own devices may open the app over the tailnet, from the local route only (LOCAL_ONLY). Only a device tailscaled lists
    as the owner's right now is taken; an empty list turns it off. It writes web.json's tailnet host and nodes, then drops the push
    subscriptions of a device that was taken out, and nothing else."""
    web = web_cfg(); ids = d.get("nodes")
    if not web or web.get("broken"): raise ValueError("this app has no settings file to save to")
    if not isinstance(ids, list) or not all(isinstance(i, str) for i in ids): raise ValueError("that isn't a list of devices")
    t = {k: v for k, v in (web.get("tailnet") if isinstance(web.get("tailnet"), dict) else {}).items() if k not in ("host", "nodes")}
    if ids:
        v = tailnet_view(port, web, get)
        if v["state"] not in ("pick", "on"): raise ValueError("Tailscale isn't set up for this app yet")
        if not set(ids) <= {x["id"] for x in v["devices"]}: raise ValueError("one of those isn't your own device on Tailscale any more. Check again")
        t.update(host=v["host"], nodes=sorted(set(ids)))
    write_web(tailnet=t)
    off = not ids or tailnet_nodes(web) - set(ids)   # a device was taken out: one that can't open the app gets no notifications either (E462)
    try: push_forget(set(ids), {h for h in (tailnet_host(web), t.get("host")) if h} if off else ())
    except OSError: raise ValueError("Saved, but notifications to a device you turned off couldn't be stopped. Try again")
    return tailnet_view(port, web_cfg() or {}, get)


def same_origin(headers, page_nav=False):
    """Origin, if sent, must be this Host. Sec-Fetch-Site, if sent, must be same-origin, or none for a typed address.
    page_nav: a link from elsewhere may open the page itself, which does nothing by being opened."""
    o = headers.get("origin")
    if o is not None:
        p = urlsplit(o)
        if p.scheme not in ("http", "https") or p.netloc.lower() != (headers.get("host") or "").lower(): return False
    return page_nav or headers.get("sec-fetch-site", "same-origin") in ("same-origin", "none")


def b64u(s): return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def rs256_ok(n, e, signed, sig):
    """RSASSA-PKCS1-v1_5 with SHA-256, in the standard library: the key is public, so timing gives nothing away."""
    k = (n.bit_length() + 7) // 8
    if len(sig) != k: return False
    digest_info = bytes.fromhex("3031300d060960864801650304020105000420") + hashlib.sha256(signed).digest()
    want = b"\0\1" + b"\xff" * (k - 3 - len(digest_info)) + b"\0" + digest_info
    return pow(int.from_bytes(sig, "big"), e, n).to_bytes(k, "big") == want


class AccessKeys:
    """Cloudflare Access's public keys, from https://<team>/cdn-cgi/access/certs, kept per URL, since each outside host can have
    its own team. Each is read hourly, or when a token names an unknown key, at most once a minute, or every 5 s while the last read
    failed: a dash restart starts with no keys, so one failed read would otherwise refuse every outside request for a minute. If they
    can't be read, tokens signed with an unknown key are refused. One team's keys never answer for another's URL."""
    def __init__(self): self.sets, self.locks, self.lock, self.failed = {}, {}, threading.Lock(), set()  # url -> (keys, read at); url -> its own lock; urls whose last read failed

    def get(self, url, kid):
        import urllib.request
        with self.lock: ulock = self.locks.setdefault(url, threading.Lock())  # held only to find the URL's lock, never during a fetch
        with ulock:  # one team's slow fetch holds up only requests for that team
            keys, t = self.sets.get(url, ({}, 0))
            age = time.time() - t
            if url not in self.sets or age > 3600 or (kid not in keys and age > (5 if url in self.failed else 60)):
                for last in (False, True):
                    try:
                        with urllib.request.urlopen(url, timeout=5) as r: got = json.load(r)["keys"]
                        keys = {k["kid"]: (int.from_bytes(b64u(k["n"]), "big"), int.from_bytes(b64u(k["e"]), "big"))
                                for k in got if k.get("kty") == "RSA" and k.get("kid")}
                        self.failed.discard(url); break
                    except Exception as e:
                        print(f"can't read the Access keys: {type(e).__name__}", file=sys.stderr, flush=True)
                        self.failed.add(url)
                        if not last: time.sleep(1)
                self.sets[url] = (keys, time.time())
            return keys.get(kid)


ACCESS_KEYS = AccessKeys()


def verify_access(token, access, keys=ACCESS_KEYS):
    """The token's claims if Cf-Access-Jwt-Assertion is good for this install: signed by the team's key, for our audience, in
    date, and from a listed email if any are listed. None otherwise. access: {"team": "x.cloudflareaccess.com", "aud": "...", "emails": [...]}."""
    team, aud = access.get("team"), access.get("aud")
    if not token or not team or not aud: return None
    try:
        head64, body64, sig64 = token.split(".")
        head, claims = json.loads(b64u(head64)), json.loads(b64u(body64))
        if head.get("alg") != "RS256" or not isinstance(claims, dict): return None  # the alg is ours to pick, never the token's
        key = keys.get(access.get("certs_url") or f"https://{team}/cdn-cgi/access/certs", head.get("kid"))
        if not key or not rs256_ok(key[0], key[1], f"{head64}.{body64}".encode(), b64u(sig64)): return None
        now_t, want_aud = time.time(), claims.get("aud")
        if claims.get("iss") != f"https://{team}" or aud not in (want_aud if isinstance(want_aud, list) else [want_aud]): return None
        if not isinstance(claims.get("exp"), (int, float)) or claims["exp"] <= now_t or claims.get("nbf", 0) > now_t + 60: return None
        emails = access.get("emails")
        if emails and str(claims.get("email", "")).lower() not in {str(x).lower() for x in emails}: return None
        return claims
    except (ValueError, TypeError, AttributeError, KeyError):
        return None


def signer_of(claims, out):
    """Who a verified token belongs to, for the label on their posts: outside.names {email: name} if listed, else the email. Only ever from the signed claims."""
    email = str(claims.get("email") or "").strip().lower()
    names = {str(k).lower(): str(v) for k, v in (out.get("names") or {}).items()} if isinstance(out.get("names"), dict) else {}
    return re.sub(r"[^\w .@+-]", "", names.get(email, email))[:60] or "unknown"


def limited_can():
    return LIMITED_CAN + ("files",) if LIMITED_FILES.exists() else LIMITED_CAN


class FullKeep:
    """When each full sign-in last saw its person's input. Keyed by a hash of the signed email, iat and aud, so one Access session
    is one key and a new sign-in starts its own. Only a session that is full now can be kept full; one already limited needs a new sign-in."""
    def __init__(self, path):
        self.path, self.lock, self.at, self.saved = path, threading.Lock(), None, 0

    def _load(self):
        if self.at is None:
            d = jload(self.path, {}) if self.path.exists() else {}
            self.at = {k: v for k, v in d.items() if isinstance(k, str) and isinstance(v, (int, float))} if isinstance(d, dict) else {}

    def last(self, key):
        with self.lock:
            self._load(); return self.at.get(key, 0)

    def touch(self, key, now):
        with self.lock:
            self._load(); self.at[key] = now
            if now - self.saved < 30: return  # written at most twice a minute; losing the last 30 s to a restart costs nothing
            self.at = {k: v for k, v in self.at.items() if now - v <= FULL_IDLE_S}
            self.saved = now
            try:
                tmp = self.path.with_suffix(".tmp"); tmp.write_text(json.dumps(self.at)); tmp.chmod(0o600); tmp.replace(self.path)
            except OSError: pass


FULL_ACTIVE = FullKeep(FULL_KEEP)


def person_can(claims, out, now=None, active=False, keep=FULL_ACTIVE):
    """(can, mode, seconds of full left) for a verified token, or None if this person isn't let in. Without outside.people: outside.can, for anyone Access let through.
    Full lasts FULL_FOR_S after sign-in, and after that for as long as the person keeps using the app (active: this request carries their input), up to FULL_IDLE_S apart."""
    if "people" not in out: return tuple(c for c in out.get("can", ["read"]) if c in CAPS), None, 0
    people = out["people"] if isinstance(out["people"], dict) else {}
    email = str(claims.get("email") or "").strip().lower()
    mode = {str(k).strip().lower(): v for k, v in people.items()}.get(email) if email else None
    if mode == "view": return tuple(c for c in limited_can() if c in ("read", "files")), "view", 0
    if mode == "limited": return limited_can(), "limited", 0
    if mode != "full": return None
    iat, now = claims.get("iat"), now or time.time()
    if not isinstance(iat, (int, float)) or isinstance(iat, bool): return limited_can(), "expired", 0
    left = iat + FULL_FOR_S - now
    if left > FULL_FOR_S + 60: return limited_can(), "expired", 0  # a token dated well ahead is no proof of a recent sign-in
    key = hashlib.sha256(f"{email}|{iat}|{claims.get('aud')}".encode()).hexdigest()
    idle = FULL_IDLE_S - (now - keep.last(key))
    if left <= 0 and idle <= 0: return limited_can(), "expired", 0
    if active: keep.touch(key, now); idle = FULL_IDLE_S
    return CAPS, "full", int(max(left, idle))


def site_profile(v):
    """One outside.sites entry as /api/access stores it; None if any part is malformed or it would refuse everyone anyway. It must
    have a team, an aud and people. No `can`: with people, can never applies, so accepting one would promise a limit that isn't there."""
    if not isinstance(v, dict) or "can" in v: return None
    one = {}
    if "names" in v:
        if not isinstance(v["names"], dict) or not all(isinstance(k, str) and isinstance(x, str) for k, x in v["names"].items()): return None
        one["names"] = v["names"]
    p = v.get("people")
    if not isinstance(p, dict) or not p or any(not isinstance(k, str) or "@" not in k or x not in LEVELS for k, x in p.items()): return None
    one["people"] = {k.strip().lower(): x for k, x in p.items()}
    a = v.get("access")
    if not isinstance(a, dict) or any(not isinstance(a.get(k), str) for k in ("team", "aud")): return None
    team, aud = a["team"].strip(), a["aud"].strip()
    if not re.fullmatch(r"[A-Za-z0-9.-]+", team) or not aud: return None  # team goes into the URL the keys are read from
    one["access"] = {"team": team, "aud": aud}
    emails = [str(e).strip() for e in a.get("emails") or [] if str(e).strip()]
    if emails: one["access"]["emails"] = emails
    sa = a.get("share_aud")   # the share pages' own Access apps (/s/*, /si/*; share_links.py), if the door has them: one audience or a list
    if isinstance(sa, str) and sa.strip(): one["access"]["share_aud"] = sa.strip()
    elif isinstance(sa, list) and [x for x in sa if isinstance(x, str) and x.strip()]: one["access"]["share_aud"] = [x.strip() for x in sa if isinstance(x, str) and x.strip()][:4]
    return one


def share_tags(v):
    """The share pages' audience tags from the form: a list of at most 4, or None if anything in it isn't a tag. [] takes them away."""
    if not isinstance(v, list) or len(v) > 4 or not all(isinstance(x, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,200}", x) for x in v): return None
    return list(dict.fromkeys(v))


def set_access(d):
    """The outside profile in web.json, from the local route only. Fields not given stay. The secret is never touched."""
    web = web_cfg()
    if not web or web.get("broken"): return False
    out = json.loads(json.dumps(web.get("outside") or {}))   # its own copy: nothing changes unless all of it is right
    old_sa = (out.get("access") if isinstance(out.get("access"), dict) else {}).get("share_aud")
    if "can" in d:
        if not isinstance(d["can"], list) or any(c not in CAPS for c in d["can"]): return False
        out["can"] = d["can"]
    if "hosts" in d:
        if not isinstance(d["hosts"], list) or not all(isinstance(h, str) and re.fullmatch(r"[A-Za-z0-9.-]+(:\d+)?", h) for h in d["hosts"]): return False
        out["hosts"] = d["hosts"]
    if "names" in d:
        if not isinstance(d["names"], dict) or not all(isinstance(k, str) and isinstance(v, str) for k, v in d["names"].items()): return False
        out["names"] = d["names"]
    if "people" in d:
        if not isinstance(d["people"], dict) or any(not isinstance(k, str) or "@" not in k or v not in LEVELS for k, v in d["people"].items()): return False
        out["people"] = {k.strip().lower(): v for k, v in d["people"].items()}
    if "sites" in d:
        if not isinstance(d["sites"], dict): return False
        clean = {}
        for h, v in d["sites"].items():
            one = site_profile(v)
            if one is None or not re.fullmatch(r"[A-Za-z0-9.-]+(:\d+)?", h) or not site_key(h) or site_key(h) in clean: return False
            had = [x for k, x in (out.get("sites") if isinstance(out.get("sites"), dict) else {}).items() if site_key(k) == site_key(h) and isinstance(x, dict) and isinstance(x.get("access"), dict)]
            if "share_aud" not in v["access"] and len(had) == 1 and had[0]["access"].get("share_aud"): one["access"]["share_aud"] = had[0]["access"]["share_aud"]   # not given stays: the form's other parts mustn't end the share links
            clean[site_key(h)] = one
        out["sites"] = clean
    if "access" in d:
        a = d["access"]
        if not isinstance(a, dict) or any(not isinstance(a.get(k, ""), str) for k in ("team", "aud")): return False
        if a.get("team", "").strip() and not re.fullmatch(r"[A-Za-z0-9.-]+", a["team"].strip()): return False  # it goes into the URL the keys are read from
        out["access"] = {k: v for k, v in {"team": a.get("team", "").strip(), "aud": a.get("aud", "").strip(),
                                           "emails": [str(e).strip() for e in a.get("emails") or [] if str(e).strip()]}.items() if v}
        if old_sa: out["access"]["share_aud"] = old_sa   # it has its own part of the form (share_aud below), so saving this one keeps it
    if "share_aud" in d:   # {"": tags of the names in hosts, "NAME": tags of that site}, and nothing else of the profile changes (E455)
        if not isinstance(d["share_aud"], dict): return False
        for name, v in d["share_aud"].items():
            tags = share_tags(v)
            if tags is None: return False
            if name == "": door = out
            else:
                door = next((x for k, x in (out.get("sites") if isinstance(out.get("sites"), dict) else {}).items() if site_key(k) == site_key(name)), None)
                if not isinstance(door, dict): return False
            acc = {k: x for k, x in (door.get("access") if isinstance(door.get("access"), dict) else {}).items() if k != "share_aud"}
            if tags and not (acc.get("team") and acc.get("aud") and (name or out.get("hosts"))): return False   # the name itself comes first: without its team no sign-in could be checked
            if acc.get("aud") in tags: return False   # the whole name's own tag: a sign-in made for the app is not one for a link
            door["access"] = {**acc, **({"share_aud": tags} if tags else {})}
    write_web(outside=out)
    return True


def write_web(**parts):
    """Saves these parts of web.json ({} or None takes one out) and leaves the rest as the file has it by now: since the caller read it, going bare may have replaced the secret (core shoplock.py), `hive web` moved the port, or another save taken a device out."""
    m = shoplock()
    with m.web_lock() if hasattr(m, "web_lock") else contextlib.nullcontext():
        now = web_cfg()
        if not now or now.get("broken"): raise ValueError("this app has no settings file to save to")
        write_private(WEB, {k: v for k, v in {**now, **parts}.items() if k not in parts or v})


def write_private(path, value):
    t = path.with_name(f".{path.name}.{os.getpid()}.{threading.get_ident()}")
    fd = os.open(t, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f: f.write(json.dumps(value, indent=1) + "\n")
    t.replace(path)


# ---------- chat: posting as the person, and what's addressed to them ----------
HIVE_BIN = HOME / "core" / "hive"
PERSON = "person"
# A test browser's session (web/test/cdp.mjs signIn sets the cookie h2_test_<port> beside the session one): the dash can't tell its session
# cookie from the person's desktop app's, so the test says so itself. What such a session posts goes on the board as TEST_PERSON, with no
# signature kept and via "web-test": the starter, asks, memory.from_person and rsi-lab's safety count read only "person" as the person, so a live
# test's post never stands in for them (ui-redesign, reviewer ruling 12052311381c). The cookie can only take authority away, so anyone may set it.
TEST_PERSON, REQ = "person-test", threading.local()
def test_session(): return bool(getattr(REQ, "test", False))
LOCK_AGENT = re.compile(r"(?!(?:person|dash)$)[a-z][a-z0-9]{3,11}")
MAX_FILE = 100 * 2**20  # one request: Cloudflare in front of the dash refuses a single body over 100 MB
MAX_CHUNK = 64 * 2**20  # one piece of a big file (under the cap, with room for headers)
MAX_BIG = 4 * 2**30     # a whole file sent in pieces
INCOMING = HOME_FILES / "incoming"
ATTACH_LOCK, ATTACHED = threading.Lock(), set()   # focus_do attach: the messages the dash has put an attach under, one each
THREAD_NAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.:-]{0,100}")
UPLOAD_REF = re.compile(r"([0-9a-f]{16})/([A-Za-z0-9_][A-Za-z0-9_.-]*)")
MENTION = re.compile(r"(?<![\w.])@([a-z0-9][a-z0-9_-]*)", re.I)
MENTION_CODE = re.compile(r"```.*?```|`[^`\n]*`", re.S)  # a name in backticks is being written about, not called
SPAWNERS = {"new", "claude", "codex", "free", "warden", "opus", "sonnet", "haiku", "fable", "astra"}


def child_env():
    return {**{k: v for k, v in os.environ.items() if k not in ("HIVE_NAME", "HIVE_DOOR")}, "HOME": str(HOME)}


def cfg():
    v = jload(HOME / "core" / "config.json", {})
    return v if isinstance(v, dict) else {}


def agents_reminder(p):
    """A reminder an agent set for its own work that went out to the person because it named nobody else: it names an agent or a flag, or never
    says "you". It stays in its chat, and is no message for the person. "Reminder you asked for: ..." is one."""
    if p.get("from") != "remind": return False
    t = re.sub(r"^\s*@" + re.escape(PERSON) + r"\s*", "", str(p.get("text", "")))
    return bool(re.search(r"^--|(?<!\w)@?a[0-9a-f]{4}\b", t)) or not re.search(r"\byou(?:rs?)?\b", t, re.I)


MODEL_FILE = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.-]*\.(?:stl|step|stp|3mf|obj)", re.I)   # what a shop that prints or mills a case takes


class BoardIndex:
    """What chat needs from the board, read only as far as it has grown: the last agent on each thread, each post's author, posts
    for the person. inbox.py decides what's addressed to whom, so this page and the door agree."""
    def __init__(self):
        self.off, self.last, self.authors, self.mine, self.answered, self.lock = 0, {}, {}, [], {}, threading.Lock()
        self.worker = {}   # thread -> the last agent to write in it, reviewers aside (press_to)
        self.stopped = {}   # stop notices: post id -> the agent whose run the person stopped, for a retry of that reply (everyday E203k)
        self.turns = {}   # thread -> [post ids since the person's last message, the agent the person stopped in them or None] (everyday E203l)
        self.threads, self.names = set(), None
        self.models = {}   # thread -> {name: folder} of the 3D files an agent attached there, the newest of each name (order_files)
        self.where, self.tests, self.wrote = {}, set(), {}   # for the test lock: post id -> thread, the chats a test session began, agent -> threads it wrote in
        self.pfiles = {}   # the person's posts with files: id -> (thread, first version's id, [paths]), so an edit keeps them (everyday E12d)

    def targets(self, p):
        if self.names is None:
            try:
                spec = importlib.util.spec_from_file_location("hive_inbox", HOME / "core" / "inbox.py")
                m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); self.names = m.names
            except Exception:
                self.names = lambda q: {str(t).lstrip("@").lower() for t in q.get("to") or []}
        return self.names(p)

    def refresh(self):
        with self.lock:
            for self.off, lines, _ in tail_steps(BOARD, self.off):
                for ln in lines:
                    try: p = json.loads(ln)
                    except ValueError: continue
                    if not isinstance(p, dict): continue
                    who, th = str(p.get("from", "")), p.get("thread") or p.get("id")
                    self.authors[p.get("id")] = who; self.threads.add(th); self.where[p.get("id")] = th
                    if who == TEST_PERSON and th == p.get("id"): self.tests.add(th)   # a new chat's thread is its first post's id
                    if LOCK_AGENT.fullmatch(who.lower()): self.wrote.setdefault(who.lower(), set()).add(th)
                    if who == "dash" and isinstance(p.get("stopped"), str): self.stopped[p.get("id")] = p["stopped"]
                    if who == PERSON and p.get("retry_of"): self.turns.get(th, [None, None])[1] = None   # a new attempt: the stop was the old one's
                    elif who == PERSON: self.turns[th] = [set(), None]
                    elif who == "dash" or AGENT_CODE.fullmatch(who.lower()):
                        turn = self.turns.setdefault(th, [set(), None]); turn[0].add(p.get("id"))
                        if who == "dash" and isinstance(p.get("stopped"), str): turn[1] = p["stopped"]
                    if AGENT_CODE.fullmatch(who.lower()):
                        for f in p.get("files") or []:
                            x = Path(str(f.get("path", ""))) if isinstance(f, dict) else None
                            if x and MODEL_FILE.fullmatch(x.name): self.models.setdefault(th, {})[x.name] = x.parent.name
                        self.last[th] = who.lower()
                        if not REVIEWER.fullmatch(who.lower()): self.worker[th] = who.lower()
                    if who == PERSON:
                        self.answered[th] = p.get("at", "")
                        if p.get("files"): self.pfiles[p.get("id")] = (th, str(p.get("edit_of") or p.get("id")), [str(f.get("path", "")) for f in p["files"] if isinstance(f, dict)])
                    elif PERSON in self.targets(p) and not agents_reminder(p):
                        self.mine.append({"id": p.get("id"), "at": p.get("at"), "from": who, "thread": th,
                                          "text": str(p.get("text", ""))[:600], "files": len(p.get("files") or [])})

    def halted(self, v):
        """The agent the person stopped while it wrote the answer post v is part of, if that answer is still its thread's last."""
        return next((who for ids, who in list(self.turns.values()) if v in ids), None)


INDEX = BoardIndex()


# ---------- the test lock: what a test session may press on a Hive's own dash ----------
# Test rounds drive the real app (projects/friction/ROUNDS.md, ui-redesign 12212252c93b). Their browser guard (tools/live.mjs, judge()) refuses
# what a test must never press; the server refuses the same here, so a script that goes round the guard is still held. Only what's listed passes:
# anything new is refused until someone adds it. It holds a session that says it's a test (the h2_test_<port> cookie); one that drops the cookie
# is not a test session any more, and this can't tell. On a throwaway dash (HIVE_HOME elsewhere) there's nothing to protect, so it's off.
TEST_LOCK = os.environ.get("HIVE_TEST_LOCK") == "1" or HOME.resolve() == Path(pwd.getpwuid(os.getuid()).pw_dir).resolve()   # the variable can only turn it on
TEST_HOLD = {"/api/guide", "/api/opened", "/api/inbox-read", "/api/inklog", "/api/page-error"}   # sent by the page itself as a chat is read: answered, nothing written, so nothing is marked read for the person
TEST_POSTS = {"/api/post", "/api/thread-meta", "/api/shown", "/api/tier", "/api/kill", "/api/stop", "/api/agent-model", "/api/agent-effort", "/api/cad/notes", "/api/focus", "/api/upload", "/api/loadtime", "/api/work-tiers"} | TEST_HOLD
TEST_NO_GET = re.compile(r"/api/(export|phone/(?!calls$|rings$)|secrets?\b|shop-signin|own-login|signin|slack-door|share-)")   # reads that do something, or show a secret
TEST_WORD = re.compile(r"^[\s>*`(]*(?:(?:approve|deny)\s+step\b|(?:conn\s+)?pair\s+[a-z0-9-]+\s+[a-z0-9]{4,16}\s*$|yes:|(?:yes|withdraw)\b\s*(?:\S\s*){0,12}\bstanding\b)", re.I | re.M)
TEST_KEYS = {"/api/post": {"text", "thread", "reply_to", "files", "simple", "model", "effort", "sig", "interrupt", "edit_of", "retry_of", "files_from", "quote", "uid"},
             "/api/thread-meta": {"thread", "title", "pin", "archived", "important", "faded"}, "/api/shown": {"thread"}, "/api/tier": {"thread", "tier"}}
TEST_MODELS, TEST_EFFORTS, TEST_MAY_START = {"opus", "sonnet", "haiku"}, {"low", "medium", "high"}, {"new", "opus", "sonnet", "haiku"}


def test_path_refusal(path, to=False):
    """Why a test session may not POST to this path at all, or None. Asked before the body is read. to: an upload aimed at Projects."""
    if path not in TEST_POSTS: return "a test may not press this on the live app"
    if path == "/api/upload" and to: return "it puts a file in Projects"


def test_refusal(path, d):
    """Why a test session may not send this body, "" when it's to be answered and dropped, or None when it passes."""
    if path in TEST_HOLD: return ""
    if path == "/api/focus": return "" if "seen" in d or "seen_home" in d or "asks" in d else "a test may not change a group on the live app"
    if path == "/api/cad/notes": return None if d.get("do") == "list" else "it writes a note on a real board"
    if path in ("/api/loadtime", "/api/upload"): return None
    INDEX.refresh()
    runs = {r["name"]: r.get("thread") for r in (jload(f, {}) or {} for f in RUN.glob("*.json")) if isinstance(r, dict) and isinstance(r.get("name"), str)}
    with INDEX.lock: tests, wrote = set(INDEX.tests), {a: set(t) for a, t in INDEX.wrote.items()}
    def own(t):
        if not isinstance(t, str): return False
        side = BTW_THREAD.fullmatch(t)
        return t in tests or bool(side) and side[1] in tests
    elsewhere = lambda a: any(not own(t) for t in wrote.get(a, ()))
    def mine(a):   # why this agent isn't one a test may call or stop
        if not isinstance(a, str) or not re.fullmatch(r"[a-z0-9]{3,12}", a): return "it names no agent"
        if a not in runs: return f"{a} isn't running"
        if not own(runs[a]): return f"{a} works in a chat no test made"
        if elsewhere(a): return f"{a} has written in other chats, so it isn't a test agent"
    def callable_(a):   # a message may also name a test agent that has stopped: every chat it ever ran or wrote in is the tests' own
        if a in runs or not re.fullmatch(r"a[0-9a-f]{4}", a): return mine(a)
        past = [e.get("thread") for e in jlines(LOG) if e.get("event") == "start" and e.get("name") == a]
        if not past: return mine(a)
        if elsewhere(a) or not all(own(t) for t in past): return f"{a} has worked in other chats, so it isn't a test agent"
    def strangers(t):   # agents in this chat who also work outside the tests' chats: a plain message could wake one
        here = {a for a, ts in wrote.items() if t in ts} | {a for a, th in runs.items() if th == t}
        return sorted(a for a in here if elsewhere(a) or a in runs and not own(runs[a]))
    keys = TEST_KEYS.get(path)
    if keys:
        extra = sorted(str(k) for k, v in d.items() if k not in keys and v not in (None, False, ""))
        if extra: return "it carries " + ", ".join(extra)[:120]
        t = d.get("thread")
        if not own(t) and not (path == "/api/post" and t in (None, "")): return "it's about a chat no test made"
    if path == "/api/work-tiers":   # Pause and Resume of one chat; the rest of this path (a whole tier, a group, a timer job) reaches past the tests' chats
        what, op = d.get("what"), d.get("op")
        if op != "unset" and not (op == "set" and d.get("tier") == "off"): return "it changes work tiers, not one chat's pause"
        if not isinstance(what, str) or not what.startswith("thread:") or not own(what[7:]): return "it pauses or resumes something no test made"
        if op == "set" and d.get("mode") not in (None, "gentle", "hard"): return "a pause is gentle or hard"
        met = strangers(what[7:]) if op == "set" else []   # a pause stops every run in the chat; a resume only puts back what was there
        if met: return f"{', '.join(met)} is in this chat and isn't a test agent, so a pause could stop it"
        extra = sorted(str(k) for k, v in d.items() if k not in ({"op", "what", "tier", "mode"} if op == "set" else {"op", "what"}) and v not in (None, False, ""))
        return "it carries " + ", ".join(extra)[:120] if extra else None
    if path in ("/api/kill", "/api/stop", "/api/agent-model", "/api/agent-effort"):
        why = mine(d.get("name"))
        if why: return why
        if path == "/api/agent-model" and d.get("model") not in ("opus", "sonnet", "haiku"): return "a test agent runs on opus, sonnet or haiku"
        if path == "/api/agent-effort" and d.get("effort") not in ("", "low", "medium", "high"): return "a test agent runs at high effort at most"
    if path != "/api/post": return None
    t, text = d.get("thread"), d.get("text")
    if text is not None and not isinstance(text, str): return "its text isn't text"
    said = text or ""   # as it goes on the board
    text = re.sub(r"[\r\x0b\x0c\x85\u2028\u2029]", "\n", said)
    text = "".join(c for c in text if c in "\n\t" or unicodedata.category(c) not in ("Cf", "Cc"))   # characters no one sees could split a word looked for below
    if TEST_WORD.search(text): return "it has a line that could be read as an approval or a pairing"
    chats = {t} if t else set()
    for k in ("reply_to", "edit_of", "retry_of", "files_from"):
        if d.get(k):
            at = INDEX.where.get(d[k]) if isinstance(d[k], str) else None
            if not t or not own(at): return f"{k} is a post outside the tests' own chats"
            chats.add(at)
    met = sorted({a for c in chats for a in strangers(c)})
    if met: return f"{', '.join(met)} is in this chat and isn't a test agent, so a message here could wake it"
    for a in {m.lower() for m in MENTION.findall(said) + MENTION.findall(text)} - TEST_MAY_START:
        why = callable_(a) if t else "a new chat may only start a new agent"
        if why: return f"it calls `{a}`: {why}"
    if d.get("model") and (not isinstance(d["model"], str) or d["model"] not in TEST_MODELS): return "a test chat runs on opus, sonnet or haiku"
    if d.get("effort") and (not isinstance(d["effort"], str) or d["effort"] not in TEST_EFFORTS): return "a test chat runs at high effort at most"


def known_agents():
    """Who a mention can call, as starter.known_agents has it: the words that start one, and anyone who has run."""
    found = set(SPAWNERS)
    for e in jlines(LOG):
        if e.get("event") == "start" and e.get("name"): found.add(str(e["name"]).lower())
    return found - set(cfg().get("not_agents") or [])


def calls_someone(text):
    """Does the text itself call an agent? @person, @all or a word that names nobody wakes no one, so the app still adds a mention."""
    said = {m.lower() for m in MENTION.findall(MENTION_CODE.sub(" ", text))} - set(cfg().get("external") or []) - {"all", "here"}
    if not said: return False
    if said & known_agents(): return True
    return bool(said & focus_and_thread_names())


def focus_and_thread_names():
    """Focus ids and thread names: hive post treats them as names too (a focus reaches its keeper, a thread gets a copy)."""
    out = set()
    try: out |= {str(f.get("id", "")).lower() for f in json.loads(foci_c.get()).get("foci") or []}
    except Exception: pass
    try: INDEX.refresh(); out |= {str(t).lower() for t in INDEX.threads}   # any thread with a post, as hive post counts them
    except Exception: pass
    return out - {""}


def thread_agent(thread):
    """The agent a plain message in this thread reaches: the last to post if it's running, else the newest run working on the thread
    (it may not have posted yet, and a running agent gets the thread's posts anyway, so starting another would double the work), else the last to post, else None."""
    INDEX.refresh()
    last = INDEX.last.get(thread)
    if last and alive((jload(RUN / f"{last}.json") or {}).get("pid")): return last
    runs = [r for r in (jload(f, {}) or {} for f in RUN.glob("*.json")) if r.get("thread") == thread and r.get("name") and alive(r.get("pid"))]
    return max(runs, key=lambda r: r.get("at") or "")["name"] if runs else last


def thread_target(thread):
    """Who a post in this thread would reach: {"who": name or None, "running": bool}."""
    who = thread_agent(thread)
    return {"who": who, "running": bool(who and alive((jload(RUN / f"{who}.json") or {}).get("pid")))}


STEP_WORD = re.compile(r"(approve|deny) step [0-9a-f]{6}-[0-9a-f]{8}", re.I)
PAIR_ACCEPTED = HOME / ".local/state/conn/pair-accepted.jsonl"  # what this dashboard took as a pairing: connectors refuse a post marked web-pair that isn't here
PAIR_WORD = re.compile(r"(?:conn )?pair [a-z0-9-]+ [A-Za-z0-9]{4,16}", re.I)  # approves a connector's pairing: bare too, and marked as typed here, the only place one counts


# Simple mode's word to the agents, on each post sent from it. Inside the head's parentheses, so the web app hides it (SOURCE in web/js/core/model.js):
# no ")" and no newline, and no "@", which would call someone. The core and the agents' prompts don't change.
VIDEO_TYPES = {".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".m4v": "video/mp4"}
AUDIO_TYPES = {".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".oga": "audio/ogg", ".opus": "audio/ogg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".flac": "audio/flac", ".weba": "audio/webm"}
class _Limit:
    """Reads at most n bytes from a file: the slice a Range request asks for."""
    def __init__(self, f, n): self.f, self.n = f, n
    def read(self, k=-1):
        k = self.n if k is None or k < 0 else min(k, self.n); b = self.f.read(k); self.n -= len(b); return b
PAGE_CSP = "sandbox allow-scripts allow-forms; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'"
SIMPLE_NOTE = ("simple mode: this person isn't technical. Plain words, no agent names or jargon, speak as one assistant, one question at a time with your recommendation, "
               "show results as links or files, a draft website as one .html file holding its own styles and pictures. For anything they must approve, say what it does, what it costs and whether it can be undone")

# Ink from the pen (web/js/ink, thread 112515205dbf): the web app attaches ink-<sheet>.json and ink-<sheet>.png and a "✎ Wrote on ..." line.
# The head then tells the agent what the picture is and how to answer on it; added only when such files come. No ")", newline or "@" (see SIMPLE_NOTE).
# It must end "plain words work too": memory.py INK_PART and starter.py WEB_HEAD match the head whole by that ending (test_memory checks).
INK_FILE = re.compile(r"ink-[A-Za-z0-9_-]{1,64}\.(?:json|png)")
INK_NOTE = ("ink: the person wrote or drew in the chat, each ink-*.png shows it on what they drew on, with rulers in an 800-unit-wide space, y down, a written line about 32 high. "
            "These rules are all you need for a check or a short answer: look at the png, then answer in one post, without reading the thread, the json or `hive help ink` first unless something you need is missing. "
            "Two exceptions: a photo of handwritten work on the sheet needs `hive check-photo` on its ink-*.json before you judge it, and a text with [board: check] or another [board: word] is answered as `hive help tutor` says: [board: next] always gets a new problem below their work, and no tick or circle on that work. "
            "If the line about the sheet says what is on their screen now, start there: your first mark goes in that part, so they see it at once, then the rest. "
            "Start the post with an ```ink fence with on=<the sheet id named on the picture>, one mark a line, a colour on each: check x,y green; circle x,y 60x30 red “kind of slip”, x,y its middle, sized to the part plus 10; "
            "missing x,y red “what kind of thing is left out”; text x,y “a short note, TeX is fine” purple, x its left end; arrow x,y -> x,y purple. To redo marks of yours, open the fence with clear, which takes away all of yours on that sheet, and draw again the ones that stand. "
            "Green is right, red only a mistake, purple your notes and steps, orange take care, never blue, which is theirs. "
            "If they sent their own working with no [board: word] and no question of their own, and one printed on the exercise is not theirs: a green check about 15 past the right end of each right line, at its height, and in each separate problem one red circle round its first slip, or missing in the gap, the label six words at most, then stop: no rule, no corrected value, no words after the fence. "
            "If they wrote a question: answer it with the steps in empty space below their newest ink, and at most two short sentences after the fence, which show as a card. "
            "Draw a list of values as stems and a function as a graph, and a circuit, a block diagram or a table too, not only in words: `hive help ink` lists how. For anything else plain words work too")
# The Next button asks for a new problem, so its post goes without the sentence about ticking working: with it, now and then Next gave only ticks.
INK_NEXT = re.compile(r"^(?:@[\w-]+\s+)*\[board: next\]")
# A plain Send names no button, so its note names none either: after two presses of Next, about one plain Send in ten got a new problem instead of ticks.
def ink_note(text):
    if INK_NEXT.match(text.strip()): return re.sub(r"If they sent their own working .*? no words after the fence\. ", "", INK_NOTE)
    if "[board:" in text: return INK_NOTE
    return re.sub(r"Two exceptions: (a photo .*? before you judge it), and a text with .*? on that work\. ", r"One exception: \1. ", INK_NOTE).replace("with no [board: word] and no question", "with no question")

# ---------- the whiteboards here (GET /api/sheets): the list the Hive Board iPad app opens on ----------
# A sheet is what the board's posts say (web/js/ink/store.js fold): an agent's ```ink fence with no on= offers one (id=, else <post>.<n>),
# an ```ink on=<id> marks it, and the person's ink-<id>.json files are their writing on it. "board" is a thread's own whiteboard.
# Ink on a message (m-<post>) or on a file's page (f-...) isn't a whiteboard, so it isn't listed. The rules below mirror grammar.js.
INK_OPEN = re.compile(r"^ {0,3}(`{3,}|~{3,})\s*ink(?=\s|$)(.*)$", re.I)
INK_CLOSE = re.compile(r"^ {0,3}(`{3,}|~{3,})\s*$")
INK_ARG = re.compile(r'(\w+)=(?:"([^"]*)"|\u201c([^\u201d]*)\u201d|(\S+))')
INK_JSF = re.compile(r"ink-(.+)\.json")
INK_SAID = re.compile(r'\u270e Wrote on sheet (\S+) "([^"\n]{0,200})"')
_JS_PROTO = {"constructor", "__defineGetter__", "__defineSetter__", "hasOwnProperty", "__lookupGetter__", "__lookupSetter__", "isPrototypeOf",
             "propertyIsEnumerable", "toString", "valueOf", "__proto__", "toLocaleString"}

def ink_clean(s):
    v = re.sub(r"[^A-Za-z0-9_-]", "", str(s or ""))[:40]
    return "s" + v if v in _JS_PROTO else v

def ink_target(on):
    s = re.sub(r"^m[:-]", "", str(on or "").strip())
    if re.fullmatch(r"[0-9a-fA-F]{12}", s): return "m-" + s.lower()
    if re.fullmatch(r"wb|board|whiteboard", s, re.I): return "board"
    return ink_clean(s)

def ink_infos(text):
    """The info strings of the ```ink fences in a post, in order, each as {key: value} (grammar.js fences and inkInfo)."""
    out, ls = [], str(text or "").replace("\r\n", "\n").replace("\r", "\n").split("\n")
    i = 0
    while i < len(ls):
        m = INK_OPEN.match(ls[i]); i += 1
        if not m: continue
        f = m[1]
        while i < len(ls):
            c = INK_CLOSE.match(ls[i]); i += 1
            if c and c[1][0] == f[0] and len(c[1]) >= len(f): break
        a = {}
        for k, q1, q2, bare in INK_ARG.findall(m[2]):
            a[k.lower()] = q1 or q2 or bare
        out.append(a)
    return out

class SheetIndex:
    """Every whiteboard on the board, read only as far as the board has grown: (thread, sheet) -> what the list shows."""
    def __init__(self): self.off, self.sheets, self.lock = 0, {}, threading.Lock()

    def _see(self, th, sid, at, **kw):
        if not sid or sid.startswith(("m-", "f-")): return
        s = self.sheets.setdefault((th, sid), {"thread": th, "sid": sid, "title": None, "at": "", "made": at, "by": None, "sends": 0})
        if at > s["at"]: s["at"] = at
        for k, v in kw.items():
            if k == "sends": s["sends"] += v
            elif v and (k != "title" or not s["title"] or kw.get("offer")): s[k] = v

    def refresh(self):
        with self.lock:
            for end, lines, start in tail_steps(BOARD, self.off):
                if start < self.off: self.sheets = {}   # the board was replaced: read it again from the top
                self.off = end
                for ln in lines:
                    if "ink" not in ln: continue
                    try: p = json.loads(ln)
                    except ValueError: continue
                    if not isinstance(p, dict): continue
                    th, at, who = str(p.get("thread") or p.get("id") or ""), str(p.get("at") or ""), str(p.get("from") or "")
                    if not th: continue
                    if who == PERSON:
                        said = dict(INK_SAID.findall(str(p.get("text") or "")))
                        for f in p.get("files") or []:
                            m = INK_JSF.fullmatch(str((f or {}).get("name") or "")) if isinstance(f, dict) else None
                            if m: self._see(th, m[1], at, title=said.get(m[1]), sends=1)
                        continue
                    n = 0
                    for a in ink_infos(p.get("text")):
                        if a.get("on"): self._see(th, ink_target(a["on"]), at)
                        else:
                            sid = ink_clean(a["id"]) if a.get("id") else f"{p.get('id')}.{n}"; n += 1
                            self._see(th, sid, at, title=(a.get("title") or "")[:200] or None, by=who.lower() or None, offer=True)

    def list(self, limit=200):
        """Newest first: [{thread, sid, title, at, made, by, sends, name}]. name is the conversation's name where one is known."""
        self.refresh()
        names = thread_names()
        try: meta = thread_meta() or {}
        except Exception: meta = {}
        out = []
        for s in sorted(self.sheets.values(), key=lambda s: s["at"], reverse=True)[:limit]:
            m = meta.get(s["thread"]) if isinstance(meta, dict) else None
            nm = (m.get("title") if isinstance(m, dict) else None) or names.get(s["thread"])
            out.append({**{k: v for k, v in s.items() if k != "offer"}, "title": s["title"] or ("Whiteboard" if s["sid"] == "board" else s["sid"]), "name": nm})
        return out


SHEETS = SheetIndex()

# /btw QUESTION in a conversation: a side question. It goes to a new thread btw-<parent>-<4 hex>, so the parent's agent never gets it
# (its inbox hook hands over only its own thread and its name), and starts a fresh agent there with the brief below in the head.
# No ")", newline or "@" in the brief (see SIMPLE_NOTE). Follow-ups in the side thread wake that same agent, as in any thread.
BTW = re.compile(r"/btw(?:\s+(.*))?", re.S | re.I)
BTW_THREAD = re.compile(r"btw-(.+)-[0-9a-f]{4}")
BTW_NOTE = ("side question, asked with /btw about thread {p}: read it with `hive read --thread {p}` and whatever logs or files you need, then answer here, briefly, with `hive post` in this thread (an answer left only in your final message never reaches the person). "
            "It's a side question, so post nothing in {p}, don't name its agents with the at sign, change nothing and start no work. If the answer calls for action, say what you'd do and let the person decide")



# ---------- approval requests (hive approve ask; the card on the thread) ----------
APPROVALS = STATE / "approvals"
APPROVAL_ID = re.compile(r"[0-9a-f]{8}")

def approvals_list():
    """Requests agents have made for the person's yes: pending ones first, then the last few answered."""
    out = []
    for f in sorted(APPROVALS.glob("*.json"), key=lambda f: f.stat().st_mtime, reverse=True)[:60] if APPROVALS.is_dir() else []:
        try: out.append(json.loads(f.read_text()))
        except (OSError, ValueError): pass
    approvals_settle(out)
    return sorted(out, key=lambda a: a.get("state") != "pending")

APPROVAL_YES_NO = re.compile(r"\s*(yes|no|approve[d]?|den(?:y|ied))\s*[.!]?\s*", re.I)
def approvals_settle(recs):
    """The same rule as hive's approval_settle: a pending request whose ask post (rec "post") has the person's signed Yes or No under it
    is settled by the newest such answer (a setup card only by a No). Signed: root's word shell logged that exact post
    and didn't mark it drafted, or a key root pinned signed the words."""
    want = {a["post"]: a for a in recs if a.get("state") == "pending" and isinstance(a.get("post"), str)}
    if not want: return
    try:
        sys.path.insert(0, str(HOME / "core")); import signed as sg
    except ImportError: return
    hits, ids = {}, [json.dumps(i).encode() for i in want]
    for p in jlines(BOARD, tail_bytes=1 << 23, having=lambda ln: b'"person"' in ln and any(i in ln for i in ids)):   # every open page asks each 1.5 s
        a = want.get(p.get("reply_to"))
        if not a or p.get("from") != "person": continue
        logged = sg.shell_posted(p)
        if sg.drafted(p): continue   # after shell_posted: root only adds rows, so a row that lands between the two reads can't slip by
        if logged: words = str(p.get("text", ""))
        else:
            c = sg.check(p)
            if c.get("state") != "pinned": continue
            words = c.get("words", "")
        if (m := APPROVAL_YES_NO.fullmatch(words)): hits[a["id"]] = (m.group(1).lower()[0] in "ya", p.get("id"))
    for a in recs:
        if a.get("id") not in hits: continue
        yes, by = hits[a["id"]]
        if yes and a.get("setup"): continue  # a setup card (hive approve ask --setup) is a step to do, not to approve: its check settles it done
        f = APPROVALS / (a["id"] + ".json")
        with KILL_LOCK:
            try: cur = json.loads(f.read_text())
            except (OSError, ValueError): continue
            if cur.get("state") != "pending": a.update(cur); continue
            cur.update(state="approved" if yes else "denied", answered=datetime.now(timezone.utc).isoformat(timespec="seconds"), by=by)
            f.write_text(json.dumps(cur)); a.update(cur)

def approval_answer(d):
    """The old unsigned button answer. Refused: every approval is a signed reply now (the person, 11281131e5a7), so a request settles only from a
    signed Yes or No under its ask post (approvals_settle). A page from before that change gets this word instead of approving for the person."""
    raise ValueError("answer with a signed Yes or No reply to the request in its conversation")

# ---------- feedback drafts (hive feedback-draft; the Send feedback window opens prefilled, the person presses Send) ----------
FB_DRAFTS = STATE / "feedback-drafts"

def feedback_drafts_list():
    out = []
    for f in sorted(FB_DRAFTS.glob("*.json"), key=lambda f: f.stat().st_mtime)[-10:] if FB_DRAFTS.is_dir() else []:
        try: out.append(json.loads(f.read_text()))
        except (OSError, ValueError): pass
    return out

def feedback_draft_done(d):
    aid = str(d.get("id") or "")
    if not APPROVAL_ID.fullmatch(aid): raise ValueError("no such draft")
    (FB_DRAFTS / (aid + ".json")).unlink(missing_ok=True)
    return {"ok": True}

_PHONE = [0.0, False]
def phone_ready():
    """True when the phone module's call service answers on its socket with its models loaded. Checked at most every 20 s."""
    if time.time() - _PHONE[0] > 20:
        try: st, b = phone_http("GET", "/health", timeout=0.4); ok = st == 200 and json.loads(b).get("models") is True
        except (OSError, ValueError): ok = False
        _PHONE[:] = [time.time(), ok]
    return _PHONE[1]


PHONE_SOCK = STATE / "phone.sock"
def sock_http(sock, method, path, body=None, headers=None, timeout=60):
    """One request to a service on a Unix socket in this account's state dir (not loopback, so no other account on the machine
    can reach it). Returns (status, headers, body)."""
    import http.client, socket
    c = http.client.HTTPConnection("localhost", timeout=timeout)
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM); s.settimeout(timeout)
    try:
        s.connect(str(sock)); c.sock = s
        c.request(method, path, body=body, headers=headers or {})
        r = c.getresponse(); return r.status, r.headers, r.read()
    finally: c.close(); s.close()


def phone_http(method, path, body=None, ctype="application/json", timeout=60, extra=None):
    """One request to the phone module's call service. Returns (status, body). extra: more headers (only the dash's own:
    X-Hive-Via for a limited sign-in, G1d; a browser's headers are never passed through)."""
    st, _, b = sock_http(PHONE_SOCK, method, path, body, {"Content-Type": ctype, **(extra or {})}, timeout); return st, b


DICT_DIR = HOME / "files" / "dictation"   # every dictated recording, kept 30 days: nothing the person says is lost (thread 11272117fa9e)
DICT_DONE = {}   # id -> threading.Event


def dictation_start(pcm, ctype):
    """Save the 16 kHz mono int16 recording as DICT_DIR/<id>.wav before anything else, then turn it into words in a thread
    (result in <id>.json). Returns the id."""
    import wave
    DICT_DIR.mkdir(parents=True, exist_ok=True)
    jid = time.strftime("%Y%m%d-%H%M%S") + "-" + secrets.token_hex(3)
    tmp = DICT_DIR / f".{jid}.wav"
    with wave.open(str(tmp), "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000); w.writeframes(pcm)
    os.replace(tmp, DICT_DIR / f"{jid}.wav")
    ev = DICT_DONE[jid] = threading.Event()
    def run():
        try:
            st, b = phone_http("POST", "/transcribe", pcm, ctype, timeout=1500)
            try: r = json.loads(b)
            except ValueError: r = {"error": f"the phone service answered {st}"}
        except TimeoutError: r = {"error": "the speech service took over 25 minutes"}
        except OSError: r = {"error": "the phone service isn't running (systemctl --user start hive-phone)"}
        r = {**r, "id": jid, "audio": f"files/dictation/{jid}.wav"}
        (DICT_DIR / f"{jid}.json").write_text(json.dumps(r)); ev.set()
    threading.Thread(target=run, daemon=True, name=f"dictation-{jid}").start()
    try:   # keep 30 days
        cut = time.time() - 30 * 86400
        for f in DICT_DIR.iterdir():
            if f.stat().st_mtime < cut: f.unlink()
    except OSError: pass
    return jid


def dictation_wait(jid, secs):
    """The words for dictation JID: waits up to SECS, then {pending: id} while still working, or {error} for an unknown id."""
    ev = DICT_DONE.get(jid)
    if ev: ev.wait(secs)
    f = DICT_DIR / f"{jid}.json"
    if f.exists():
        try: return json.loads(f.read_text())
        except ValueError: pass
    if ev: return {"pending": jid, "id": jid}
    return {"error": "that recording's words were lost when the dashboard restarted; the audio is kept", "id": jid, "audio": f"files/dictation/{jid}.wav"} if (DICT_DIR / f"{jid}.wav").exists() else {"error": "no such recording", "id": jid}


def voice_ready():
    """True when the voice module's service has proved itself working: its self-test passed and its heartbeat is under 2 minutes old."""
    st = jload(HOME / ".hive" / "voice-status.json", {})
    return isinstance(st, dict) and st.get("ok") is True and isinstance(st.get("at"), (int, float)) and time.time() - st["at"] < 120


# Where voice calls stand on this install, for Settings > This device (projects/everyday/VOICE.md V1). core/dist/install.sh builds them in the
# background on a first Linux install and leaves its traces in ~/.hive: voice-skipped (why it didn't), voice-setup.pid while the build runs,
# voice-setup.rc (its exit code) when it ends, voice-setup.log. Try again (behind the modules cap) runs the same build. It runs outside this
# app's service (systemd-run), whose memory cap is far below what the build needs. HIVE_VOICE_CMD replaces the build in tests: no download, no unit.
VOICE_DIR = HOME / ".hive"
VOICE_BUILD = 'phone setup; p=$?; voice setup; v=$?; [ $p = 0 ] && exit $v; exit $p'
VOICE_WRAP = 'exec >"$HOME/.hive/voice-setup.log" 2>&1 </dev/null\necho $$ >"$HOME/.hive/voice-setup.pid"\nsh -c {cmd}\necho $? >"$HOME/.hive/voice-setup.rc"\n'
VOICE_NO_RETRY = ("own-account", "wsl", "not-linux", "no-service")  # their own install's choice, or a place the build can't run: said, not offered

def _voice_alive(pid):
    """The build's shell is still running (not a zombie, and not another program that got its number after a restart)."""
    try: return pid > 0 and b"voice-setup" in Path(f"/proc/{pid}/cmdline").read_bytes() and Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[0] != "Z"
    except (OSError, IndexError): return False

def voice_view():
    """One of: ready, building, failed, starting, stopped, unset, skipped. With why (a reason code), log (the log's last lines) and since (epoch)."""
    def read(name):
        try: return (VOICE_DIR / name).read_text().strip()
        except OSError: return None
    log, pidf, rc, skip = VOICE_DIR / "voice-setup.log", read("voice-setup.pid"), read("voice-setup.rc"), read("voice-skipped")
    def tail():
        try: lines = [l.rstrip() for l in log.read_text(errors="replace").splitlines() if l.strip()]
        except OSError: return ""
        return "\n".join(lines[-6:])[-700:]
    def mtime(f):
        try: return f.stat().st_mtime
        except OSError: return None
    has = (HOME / "modules" / "phone").is_dir()
    base = {"can_retry": True}
    if phone_ready(): return {**base, "state": "ready", "memos": voice_ready(), "ffmpeg": bool(shutil.which("ffmpeg"))}
    building = pidf is not None and rc is None and _voice_alive(int(pidf) if pidf.isdigit() else 0)
    if building: return {**base, "state": "building", "since": mtime(VOICE_DIR / "voice-setup.pid"), "log": tail(), "can_retry": False}
    if rc is not None:
        if rc != "0": return {**base, "state": "failed", "rc": rc, "since": mtime(VOICE_DIR / "voice-setup.rc"), "log": tail()}
        t = mtime(VOICE_DIR / "voice-setup.rc") or 0
        return {**base, "state": "starting" if time.time() - t < 180 else "stopped", "since": t, "log": tail()}
    if pidf is not None: return {**base, "state": "failed", "rc": None, "since": mtime(VOICE_DIR / "voice-setup.pid"), "log": tail()}  # the build stopped without an exit code: killed, or the machine restarted
    if log.exists():  # a build from an install that kept no pid or exit code
        t = mtime(log) or 0
        return {**base, "state": "building" if time.time() - t < 900 else "failed", "rc": None, "since": t, "log": tail(), "can_retry": time.time() - t >= 900}
    if skip and not has:
        why = skip.split()[0]; out = {**base, "state": "skipped", "why": why, "can_retry": why not in VOICE_NO_RETRY}
        if why == "small":
            n = (skip.split() + ["?"] * 4)[1:4]; out.update(need_gb=n[0], free_gb=n[1], mem_gb=n[2])
        return out
    if has: return {**base, "state": "unset"}
    if (HOME / ".hive-voice-added").exists(): why = "removed"
    elif (HOME / ".hive-account").exists(): why = "own-account"
    elif "microsoft" in (Path("/proc/version").read_text().lower() if Path("/proc/version").exists() else ""): why = "wsl"
    else: why = "older"
    return {**base, "state": "skipped", "why": why, "can_retry": why not in VOICE_NO_RETRY}

def voice_resume():
    """At the app's start: run a voice build again that the machine went down on (a pid, no exit code, nothing running). Once: a build that takes
    the machine down would do it at every start. A removed module stays removed, and before .hive-installed the install line does this itself."""
    once = VOICE_DIR / "voice-resumed"
    if once.exists() or not all((HOME / n).exists() for n in (".hive-installed", ".hive-voice-added", "modules/phone", "modules/voice")): return False
    if not (VOICE_DIR / "voice-setup.pid").exists() or (VOICE_DIR / "voice-setup.rc").exists() or voice_view()["state"] != "failed": return False
    once.touch()
    try: voice_retry(auto=True)
    except Exception as e: print(f"voice: couldn't start the cut-off build again: {e}", file=sys.stderr, flush=True); return False
    return True

def voice_retry(auto=False):
    """Try again / Set up voice: add the two modules if they are missing and run the build in the background. Never waits on it."""
    v = voice_view()
    if v["state"] == "ready": raise ValueError("voice calls already work")
    if not v.get("can_retry"): raise ValueError("voice is still being set up" if v["state"] == "building" else "voice can't be set up on this install from here")
    for m in ("phone", "voice"):
        if not (HOME / "modules" / m).is_dir(): module_do("add", m)
    VOICE_DIR.mkdir(parents=True, exist_ok=True)
    for n in ("voice-setup.rc", "voice-setup.pid", "voice-skipped"): (VOICE_DIR / n).unlink(missing_ok=True)
    if not auto: (VOICE_DIR / "voice-resumed").unlink(missing_ok=True)   # a build the person starts may be picked up once too
    (HOME / ".hive-voice-added").touch()
    _PHONE[0] = 0.0
    test = os.environ.get("HIVE_VOICE_CMD")
    import shlex
    script = VOICE_DIR / "voice-setup.sh"  # a file, so systemd doesn't expand the $s on its command line
    script.write_text(VOICE_WRAP.format(cmd=shlex.quote(test or VOICE_BUILD)))
    path = f"{HOME / '.local' / 'bin'}:{os.environ.get('PATH', '/usr/bin:/bin')}"
    if not test and shutil.which("systemd-run"):
        r = subprocess.run(["systemd-run", "--user", "--collect", "--quiet", f"--unit=hive-voice-setup-{int(time.time())}", f"--setenv=PATH={path}", f"--setenv=HOME={HOME}",
                            "sh", str(script)], capture_output=True, text=True, env=child_env(), timeout=30)
        if r.returncode == 0: return {"ok": True, "via": "systemd-run"}
    subprocess.Popen(["sh", str(script)], env={**child_env(), "PATH": path}, cwd=str(HOME), start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return {"ok": True, "via": "test" if test else "child"}


# Must match EDIT_NOTE in web/js/core/model.js, byte for byte: the page signs it.
# An approval line (root's card takes these three, web/js/ui/wordkind.js KINDS). Once the card is on (word_card), the dashboard never posts one as an
# ordinary message: Send opens the card, and only Confirm there makes it the person's word. A page loaded before a change to those kinds (a tab or
# the home-screen app left open) can still post one plainly, and then the person thinks it counts when it doesn't (the person, 112510214daf). So
# /api/post refuses one unless the page says it means it (plain_word: the composer where there's no card for it, e.g. the tailnet).
WORD_LINE = re.compile(r"\s*(?:yes:|yes, standing:|withdraw standing:)", re.I)
STALE_WORD = ("Not sent: an approval counts only once you confirm it on root's card. Reload the page (or close and reopen the app, and sign in "
              "if asked), then send it from the conversation's message box, where Send becomes Approve.")
def stale_word(text, plain_word, card):
    """True when /api/post should refuse this text: an approval line, the card is on, and the page didn't say it sends it plainly on purpose."""
    return bool(card) and plain_word is not True and bool(WORD_LINE.match(str(text or "")))
EDIT_NOTE = "(edited message {v}: this version replaces it. Answer it instead, as if that message and your answer to it were never sent; anything already done for it stays done, so don't redo it.)\n"

def person_post(text, thread=None, reply_to=None, uploads=(), signer=None, limited=False, simple=False, model=None, sig=None, interrupt=False, effort=None, notice=False, edit_of=None, retry_of=None, files_from=None, focus=None, track=None, send=None):
    """A post as the person. As the Slack mirror does it: a plain message wakes the agent on the thread (thread_agent), a reply wakes the author
    of the post replied to, and no thread (or a thread with no agent yet) starts a new agent. Mentions in the text win.
    signer: who signed in, from a verified Access token, when more than one person can: it heads the text, so an agent and the board can see who wrote it.
    sig: ignored. Post keys are retired (projects/safety-gates/post-keys): the shell mark is the person's proof, so nothing signed goes to hive post.
    notice: the text is the server's own words for a click (the effort restart). It and a /btw go unsigned, so they carry via "web-notice": the board
    and the safety count (projects/rsi-lab/safety.py unsigned_person) can tell them from a typed post that lost its signature, and the broker never takes one as an approval.
    interrupt: the conversation's Interrupt button: hive post --interrupt, so a working agent gets it now (core/starter.py interrupt_step). A post of only
    attachments keeps no text of its own: the files show as files.
    edit_of: the person edited their message with this id (its first version) in this thread; retry_of: they asked for another answer in place
    of the agent's reply with this id. Both go on the board as fields (hive post --edit-of/--retry-of) and the chat draws them as versions; the
    agent reads a one-line note on what to do (everyday E12). A retry has no typed text, so it goes unsigned, like a notice.
    files_from: with edit_of, the version being edited (its id): its files go with the new version, so editing the words keeps them (E12d).
    focus: a new chat started under this group (the composer's picker): the first post carries group:ID, so the starter gives the agent the
    group's instructions even before the thread's tag lands (core/starter.py group_of), and the thread is filed there right after (E37).
    send: post_once's key for this message, kept on the post, so a repeat finds it on the board.
    Returns {"id", "thread", "said"}, or raises ValueError with a sentence for the page."""
    text = str(text or "").strip()
    focus = str(focus or "").lower() or None
    if focus and (thread or not FOCUS_ID.fullmatch(focus)): focus = None
    track = str(track or "").lower() if focus else ""   # track: a named track in that focus (a track card's +, projects/ui-redesign/ROUTING.md step 3); the chat is filed under it too
    if track and not FOCUS_ID.fullmatch(track): track = ""
    for k, v in (("edit", edit_of), ("retry", retry_of)):
        if v is not None and (not thread or not re.fullmatch(r"[0-9a-f]{6,20}", str(v))): raise ValueError(f"the message to {k} isn't one in this conversation")
    if retry_of: text, notice, interrupt, reply_to, uploads = "", True, False, None, ()
    if edit_of:   # the page puts the note in front itself and signs it with the words, so the edit's signature holds (core/signed.py lets nothing else in front)
        reply_to, note = None, EDIT_NOTE.format(v=edit_of)
        if not text.startswith(note): text = note + text
        if not text[len(note):].strip(): raise ValueError("nothing to send")
    refs = [UPLOAD_REF.fullmatch(str(u)) for u in uploads or []]
    if not all(refs): raise ValueError("an attachment wasn't recognised")
    paths = [INCOMING / m[1] / m[2] for m in refs]
    if not all(p.is_file() and not p.is_symlink() for p in paths): raise ValueError("an attachment is gone; attach it again")
    kept = []
    if edit_of and files_from:
        INDEX.refresh(); kf = INDEX.pfiles.get(str(files_from))
        if not kf or kf[0] != str(thread) or kf[1] != str(edit_of): raise ValueError("the message's files aren't in this conversation")
        kept = [Path(f) for f in kf[2]]
        if not all(f.parent == HOME_FILES / str(files_from) and f.is_file() and not f.is_symlink() for f in kept): raise ValueError("a file of that message is gone")
    if thread and not THREAD_NAME.fullmatch(str(thread)): raise ValueError("a thread name is letters, digits and . _ : -")
    if not text and not paths and not retry_of: raise ValueError("nothing to send")
    if model and model not in PICK_MODELS: raise ValueError("that model isn't one of " + ", ".join(PICK_MODELS))
    if effort and effort not in EFFORTS: raise ValueError("that effort isn't one of " + ", ".join(EFFORTS))
    btw = BTW.fullmatch(text)
    if btw:
        if not thread: raise ValueError("/btw asks aside about a conversation, so send it from one")
        if not (btw[1] or "").strip(): raise ValueError("write the side question after /btw")
        parent = BTW_THREAD.fullmatch(str(thread)); parent = parent[1] if parent else str(thread)   # asked from a side thread: still about the main one
        thread, text, reply_to = f"btw-{parent[:90]}-{secrets.token_hex(2)}", btw[1].strip(), None
    # Approving a step goes to the broker, which takes only a whole line in this form from a plain person post. So it stays bare, with nothing added;
    # a limited sign-in's posts are marked and never count, whatever lines they hold.
    pairing = not limited and not paths and not test_session() and bool(PAIR_WORD.fullmatch(text.strip()))
    word = pairing or (not limited and not paths and bool(STEP_WORD.fullmatch(text.strip())))
    if word: text, reply_to, signer, simple = text.strip(), None, None, False
    ink = any(INK_FILE.fullmatch(p.name) for p in paths)
    if signer or simple or btw or ink: text = "(" + (f"from {signer}, " if signer else "") + "web app" + (f", {SIMPLE_NOTE}" if simple else "") + (", " + BTW_NOTE.format(p=parent) if btw else "") + (f", {ink_note(text)}" if ink else "") + f") {text}"
    INDEX.refresh()
    who = None
    if reply_to:
        reply_to = str(reply_to)
        if not re.fullmatch(r"[0-9a-f]{6,20}", reply_to) or reply_to not in INDEX.authors: raise ValueError("the post replied to isn't on the board")
        author = INDEX.authors[reply_to].lower()
        who = author if AGENT_CODE.fullmatch(author) else None
        text = f"reply to message {reply_to}: {text}"
    if edit_of or retry_of:
        INDEX.refresh(); v = str(edit_of or retry_of); author = INDEX.authors.get(v, "").lower()
        if edit_of and author != PERSON: raise ValueError("only your own messages can be edited")
        # a stopped answer is written again by the agent whose run it was, even where a helper or an earlier post of its own starts it (E203l)
        halted = str(INDEX.halted(v) or "").lower() if retry_of else ""
        if retry_of and author == "dash": author = INDEX.stopped.get(v, "").lower()
        if halted and AGENT_CODE.fullmatch(author): author = halted   # a dashboard notice in that turn stays what it is
        if retry_of and not AGENT_CODE.fullmatch(author): raise ValueError("only an agent's reply can be tried again")
        if retry_of: who = author
        if retry_of: text = (f"(retry of reply {v}: the person asked for another answer in its place. Write that answer again from scratch as a new attempt. The chat shows it as a newer version of that reply, so don't mention the earlier one or this note.)")
    routed = False
    if not word and not calls_someone(text):
        who = who or (thread_agent(thread) if thread else None)
        text = f"@{who or 'new'} {text}"
        # we picked the name, so a dead agent's heir may take it; only a typed name brings a dead agent back. Retry on the answer the person
        # stopped is theirs to that agent: their stop made it dead, and the same one writes the new answer (everyday E203l), as after Stop.
        routed = bool(who) and not (retry_of and (halted or INDEX.authors.get(str(retry_of)) == "dash"))
    if pairing:  # before the post, so a connector reading the board always finds it
        PAIR_ACCEPTED.parent.mkdir(parents=True, exist_ok=True)
        with PAIR_ACCEPTED.open("a") as f: f.write(json.dumps({"at": time.time(), "text": text}) + "\n")
    test = test_session()
    cmd = [str(HIVE_BIN), "post", "--as", TEST_PERSON if test else PERSON] + (["--thread", str(thread)] if thread else []) + (["--to", who] if who else []) + (["--routed"] if routed else []) + (["--reply-to", reply_to] if reply_to else []) + (["--model", PICK_MODELS[model]] if model else []) + (["--effort", effort] if effort and not word else []) + (["--interrupt"] if interrupt and not limited and not word else []) + (["--edit-of", str(edit_of)] if edit_of else []) + (["--retry-of", str(retry_of)] if retry_of else []) + (["--tag", f"group:{focus}"] if focus else []) + (["--tag", f"track:{focus}/{track}"] if track else [])
    for p in paths + kept: cmd += ["--file", str(p)]
    r = subprocess.run(cmd, input=text, text=True, capture_output=True, env={**child_env(), **({"HIVE_POST_VIA": "web-notice"} if (notice or btw) and not limited else {}), **({"HIVE_POST_VIA": "limited"} if limited else {}), **({"HIVE_POST_VIA": "web-pair"} if pairing else {}), **({"HIVE_POST_VIA": "web-test"} if test else {}), **({"HIVE_POST_SEND": send} if send else {})}, cwd=str(HOME), timeout=60)
    if r.returncode: raise ValueError(short(r.stderr, 300) or "the post failed")
    for p in paths: shutil.rmtree(p.parent, ignore_errors=True)
    pid = r.stdout.strip()
    if focus and not btw:
        try: focus_do({"thread": pid, "focus": focus})
        except (ValueError, OSError, subprocess.SubprocessError): pass   # it stays in Misc, where the title menu can file it
        if track:   # focus.py makes no track from --add alone: a track gone meanwhile only leaves the chat in its focus
            try: subprocess.run(["nice", "-n", "15", sys.executable, "-I", str(HOME / "core" / "focus.py"), "track", focus, track, "--add", pid], capture_output=True, text=True, timeout=30, env={**os.environ, "HIVE_NAME": "person"}); foci_c.t = 0
            except (OSError, subprocess.SubprocessError): pass
    return {"id": pid, "thread": thread or pid, "said": short(r.stderr.replace("hive post: ", "", 1), 300)}


# The page gives each message an id of its own (uid) and sends it again by itself when no answer came back. The first try may have landed all the
# same (the connection dropped after the post, or a closed tab), so a repeat gets the first one's answer and posts nothing. One still being posted
# makes the repeat wait for it. A refusal isn't kept: that message can go again. The file carries them through a restart.
SENT_UID, SENT_DAYS, SENT_MAX = re.compile(r"[A-Za-z0-9-]{8,64}"), 30, 5000
SENT_CV, SENT_NOW, SENT_IDS = threading.Condition(), set(), None

def sent_ids():
    """key -> answer, read from the file once and trimmed. Called holding SENT_CV."""
    global SENT_IDS
    if SENT_IDS is None:
        f, old = STATE / "web-sent.jsonl", time.time() - SENT_DAYS * 86400
        rows = [e for e in jlines(f) if isinstance(e.get("k"), str) and isinstance(e.get("res"), dict)]
        keep = [e for e in rows if (e.get("at") or 0) > old][-SENT_MAX:]
        if len(keep) < len(rows):
            try:
                tmp = f.with_name(f.name + ".tmp"); tmp.write_text("".join(json.dumps(e) + "\n" for e in keep)); tmp.replace(f)
            except OSError: pass
        SENT_IDS = {e["k"]: e["res"] for e in keep}
    return SENT_IDS

def on_board(k):
    """The answer for the message sent under key k, read off its post, or None. The receipt file misses one when the app stopped, or gave up waiting, right after the post."""
    try:
        with BOARD.open("rb") as f, contextlib.closing(mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)) as m:   # 25 ms for 98 MB
            if (at := m.rfind(f'"send": "{k}"'.encode())) < 0: return None   # in a post's own words the quotes are escaped, so this is the field
            end = m.find(b"\n", at); p = json.loads(m[m.rfind(b"\n", 0, at) + 1:end if end >= 0 else len(m)])
        return {"id": p["id"], "thread": p.get("thread") or p["id"], "said": ""} if p.get("send") == k and p.get("from") == PERSON else None
    except (OSError, ValueError, KeyError): return None

def post_once(uid, who, do):
    """do(key) and its answer, once per uid and sign-in (who). A page without a uid (an old copy still open) posts as it always did: do(None)."""
    if not isinstance(uid, str) or not SENT_UID.fullmatch(uid): return do(None)
    k = hashlib.sha256(f"{who}\0{uid}".encode()).hexdigest()[:32]
    with SENT_CV:
        while k in SENT_NOW: SENT_CV.wait(90)
        ids = sent_ids()
        if k in ids: return ids[k]
        SENT_NOW.add(k)
    try:
        res = on_board(k)
        if not res:
            try: res = do(k)
            except (ValueError, subprocess.SubprocessError):
                if not (res := on_board(k)): raise   # it failed after the post was made: sent all the same
        with SENT_CV:
            ids[k] = res
            while len(ids) > SENT_MAX: del ids[next(iter(ids))]
            try:
                with (STATE / "web-sent.jsonl").open("a") as f: f.write(json.dumps({"k": k, "at": round(time.time()), "res": res}) + "\n")
            except OSError: pass   # still known until a restart
        return res
    finally:
        with SENT_CV: SENT_NOW.discard(k); SENT_CV.notify_all()


PAGE_NOTE = "(web app, page edited by hand: nothing to answer. If asked to change this page again, start from this version.) Edited this page by hand."
PAGE_TITLE = re.compile(r'[^"\n]{1,120}')

def page_edit_post(page, thread, limited=False):
    """POST /api/post with page {code, title}: the person edited a page (an html block) by hand (everyday E43). The server builds the post itself: a note,
    then the code in a backtick fence longer than any backtick run in it, so every @ in the code is inside code for hive, the starter and the inbox (their CODE
    regex). It names nobody and goes unsigned via "web-notice" with the tag page:edit, so no agent wakes, no ask is filed (core/asks.py) and no wait ends
    (core/continuation.py person_waiter); the chat draws it as the page's newest version (chatPages), with the old one behind the arrows."""
    if not isinstance(page, dict): raise ValueError("the page wasn't sent")
    code, title = str(page.get("code") or ""), page.get("title")
    if not code.strip(): raise ValueError("the page is empty")
    if len(code) > 2**19: raise ValueError("the page is too big to post")
    if not thread or not THREAD_NAME.fullmatch(str(thread)): raise ValueError("a page is edited in its conversation")
    title = str(title).strip() if title else ""
    if title and not PAGE_TITLE.fullmatch(title): title = ""
    run = max([len(m) for m in re.findall(r"`+", code)] + [2])
    fence = "`" * max(3, run + 1)
    info = "html" + (f' title="{title}"' if title else "")
    text = f"{PAGE_NOTE}\n\n{fence}{info}\n{code.rstrip()}\n{fence}"
    # The fence is longer than any backtick run in the code, and the chat's markdown (ui/markdown.js FENCE) honours that; but hive, the starter and the inbox
    # mask code with a lazy ```.*?``` (same as MENTION_CODE), so ``` inside the code can expose an @name to them: calls_someone sees what they would.
    if calls_someone(text): raise ValueError("the page names an agent with the at sign where the Hive would read it as a call (often after a ``` inside the code); change that @name and save again")
    test = test_session()
    cmd = [str(HIVE_BIN), "post", "--as", TEST_PERSON if test else PERSON, "--thread", str(thread), "--tag", "page:edit"]
    r = subprocess.run(cmd, input=text, text=True, capture_output=True, env={**child_env(), "HIVE_POST_VIA": "web-test" if test else "limited" if limited else "web-notice"}, cwd=str(HOME), timeout=60)
    if r.returncode: raise ValueError(short(r.stderr, 300) or "the post failed")
    return {"id": r.stdout.strip(), "thread": str(thread), "said": short(r.stderr.replace("hive post: ", "", 1), 300)}

# @question in the Chat side search: a normal agent in the hidden thread `side`, answering in one line and bringing threads up with `hive show`.
# Posted as dash, not person: it's not an ask to register or a post the agent owes the person a chat reply on (asks.py, inbox.waker). The same agent
# wakes for each question, keeping what it read, until its context is full; then --routed hands over to its heir. No "@" in the note (see SIMPLE_NOTE).
SIDE_THREAD, SIDE_MODEL = "side", "haiku"
SIDE_NOTE = ("(question typed in the dash's side search, {who}) The answer shows there, not in a chat. Look it up, a few searches at most, with `hive search WORDS`, `hive read --thread T`, `kb find WORDS`. "
             "For each thread that helps, at most 5, run `hive show THREAD --why \"why it fits, under 10 words\"`. Last, post once with `hive post --thread side`: the text is [{tag}] and then one plain line under 25 words that answers it, "
             "saying so if you found nothing. Change nothing, start no work, name nobody with the at sign, set no status bar, then stop.\nQuestion: {q}")

def side_ask(q, signer=None, limited=False):
    """POST /api/side-ask: wakes the sidebar agent. Returns the tag its answer starts with, which the page waits for."""
    q = " ".join(str(q or "").replace("@", " ").split())[:500]
    if not q: raise ValueError("write the question")
    who, tag = thread_agent(SIDE_THREAD), secrets.token_hex(2)
    text = SIDE_NOTE.format(who=f"from {signer}" if signer else "web app", tag=tag, q=q)
    cmd = [str(HIVE_BIN), "post", "--as", "dash", "--thread", SIDE_THREAD, "--to", who or "new", "--model", SIDE_MODEL] + (["--routed"] if who else [])
    r = subprocess.run(cmd, input=text, text=True, capture_output=True, env={**child_env(), **({"HIVE_POST_VIA": "limited"} if limited else {})}, cwd=str(HOME), timeout=60)
    if r.returncode: raise ValueError(short(r.stderr, 300) or "the post failed")
    return {"id": r.stdout.strip(), "tag": tag}


def incoming_sweep(now=None):
    """Drop ~/files/incoming/<token> folders untouched for a day: a file attached and never sent, or a big upload in pieces left half way
    (files-part1-review.md 10). Its newest file's time counts, not the folder's, so a long upload still taking pieces stays."""
    now = now or time.time()
    try: ds = list(INCOMING.iterdir())
    except OSError: return
    for d in ds:
        try:
            if d.is_symlink() or not d.is_dir(): continue
            if now - max([d.stat().st_mtime] + [f.lstat().st_mtime for f in d.iterdir()]) > 86400: shutil.rmtree(d, ignore_errors=True)
        except OSError: pass


UPLOAD_TMP = re.compile(r"\.upload-[0-9a-f]{16}")


def files_tmp_sweep(root=None, now=None, max_dirs=50000):
    """Remove the hidden .upload-<token> files a crash inside files_put_land left in a Projects folder, a day old or more (review 11).
    Run once at start-up; skips dot folders and node_modules and stops after max_dirs folders. Returns how many it removed."""
    root, now, n, seen = Path(root or HOME / "projects"), now or time.time(), 0, 0
    for dp, dns, fns in os.walk(root):
        seen += 1
        if seen > max_dirs: break
        dns[:] = [x for x in dns if not x.startswith(".") and x != "node_modules"]
        for f in fns:
            if not UPLOAD_TMP.fullmatch(f): continue
            try:
                st = os.lstat(os.path.join(dp, f))
                if stat.S_ISREG(st.st_mode) and now - st.st_mtime > 86400: os.unlink(os.path.join(dp, f)); n += 1
            except OSError: pass
    return n


def save_upload(name, length, src):
    """Write a request body to ~/files/incoming/<token>/<name> without holding it in memory. Returns what /api/post takes."""
    INCOMING.mkdir(parents=True, exist_ok=True)
    incoming_sweep()
    safe = re.sub(r"[^A-Za-z0-9_.-]+", "_", Path(str(name)).name).lstrip(".-") or "file"
    tok = secrets.token_hex(8)
    (INCOMING / tok).mkdir(mode=0o700)
    left = length
    with open(INCOMING / tok / safe, "wb") as f:
        while left > 0:
            b = src.read(min(left, 2**20))
            if not b: break
            f.write(b); left -= len(b)
    if left:
        shutil.rmtree(INCOMING / tok, ignore_errors=True)
        raise ValueError("the upload stopped early")
    return {"ref": f"{tok}/{safe}", "name": safe, "size": length}


def save_chunk(name, tok, off, total, n, src):
    """One piece of a big file, written at its offset in ~/files/incoming/<tok>/<name>. tok "" starts a file. A repeated piece (a retry) rewrites
    from its offset. Returns {"id"} until the last piece lands, then what /api/post takes."""
    if not 0 <= total <= MAX_BIG: raise ValueError("a file can be up to 4 GB")
    if not (0 <= off < total or off == total == 0) or off + n > total: raise ValueError("that piece is outside the file")   # an empty file is one empty piece
    safe = re.sub(r"[^A-Za-z0-9_.-]+", "_", Path(str(name)).name).lstrip(".-") or "file"
    if not tok:
        INCOMING.mkdir(parents=True, exist_ok=True)
        if off: raise ValueError("start at the beginning")
        incoming_sweep()
        tok = secrets.token_hex(8)
        (INCOMING / tok).mkdir(mode=0o700)
    elif not re.fullmatch(r"[0-9a-f]{16}", tok) or not (INCOMING / tok).is_dir(): raise ValueError("that upload isn't open any more")
    path = INCOMING / tok / safe
    have = path.stat().st_size if path.exists() else 0
    if off > have: raise ValueError("a piece is missing")
    with open(path, "r+b" if path.exists() else "wb") as f:
        f.seek(off); f.truncate(off); left = n
        while left > 0:
            b = src.read(min(left, 2**20))
            if not b: break
            f.write(b); left -= len(b)
    if left: raise ValueError("the upload stopped early")
    if off + n < total: return {"id": tok}
    return {"ref": f"{tok}/{safe}", "name": safe, "size": total}


# ---------- plans and secrets ----------
SECRETS = HOME / ".config/hive/secrets"
SECRET_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}")
MAX_SECRET = 64 * 1024
PROJECT_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}")
MAX_PLAN = 128 * 1024


def dash_note(text, thread):
    """A line on the board from the dash that wakes nobody."""
    p = {"id": datetime.now().strftime("%m%d%H%M") + secrets.token_hex(2), "at": now_iso(), "from": "dash", "to": [], "thread": thread, "text": text}
    board_line(p)


MAIL_DIR = Path(os.environ.get("HIVE_MAIL_ROOT", "/var/lib/hive-mail")) / "hive"
MAIL_ID = re.compile(r"[0-9A-Za-z._-]{1,80}")


def _ctl(s): return "".join(c for c in str(s) if c in "\n\t" or (c >= " " and c != "\x7f" and not 0x200e <= ord(c) <= 0x200f and not 0x202a <= ord(c) <= 0x202e and not 0x2066 <= ord(c) <= 0x2069))


def _mail_at(stem):
    """hive-mail names each mail by when it came (20261106T020631Z-...): that time, for sorting a held mail among the rest."""
    m = re.match(r"(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z", stem)
    return "{}-{}-{}T{}:{}:{}Z".format(*m.groups()) if m else ""


def mail_view(limit=200):
    """The owner's mail copy (hive-mail inbox, read-only). Plain text only; control and bidi characters stripped; attachments by name and size.
    Held mail (marks stay in the store) shows as a stub. Gated by the `files` capability in GET_CAP; never goes on the board."""
    out, err, unset = [], None, False
    try: names = sorted((f for f in (MAIL_DIR / "inbox").iterdir() if f.suffix == ".json" and MAIL_ID.fullmatch(f.stem)), key=lambda f: f.name, reverse=True)[:limit]
    except FileNotFoundError: names, unset = [], True   # no mail set up on this machine is a state, not a failure
    except OSError: names, err = [], "The mail folder can't be read from here."
    for f in names:
        try:
            if f.is_symlink() or f.stat().st_size > 3_000_000: continue
            d = json.loads(f.read_text("utf-8", "replace"))
        except (OSError, ValueError): continue
        if not isinstance(d, dict): continue
        if d.get("held"): out.append({"id": f.stem, "held": True, "at": _mail_at(f.stem)}); continue
        att = [{"name": _ctl(a.get("name", ""))[:200], "size": a.get("size") if isinstance(a.get("size"), int) else None} for a in (d.get("attachments") or [])[:20] if isinstance(a, dict)]
        got, to = _ctl(d.get("received_at", ""))[:40], d.get("to") if isinstance(d.get("to"), list) else []
        box = _ctl(to[0])[:200] if to and isinstance(to[0], str) else "hive"
        fr = "you" if d.get("from") == "owner" else _ctl(d.get("from") or "")[:200]
        out.append({"id": f.stem, "subject": _ctl(d.get("subject", ""))[:300], "date": _ctl(d.get("date", ""))[:80], "received_at": got,
                    "text": _ctl(d.get("text", ""))[:100_000], "truncated": bool(d.get("truncated")), "attachments": att,
                    "box": box, "with": fr, "at": got or _mail_at(f.stem), "msgs": [{"dir": "in", "from": fr, "to": box, "at": got, "text": _ctl(d.get("text", ""))[:100_000], "attachments": att}]})
    lab = hivelab_mail()
    if lab: unset = False
    out = sorted(out + lab, key=lambda m: m.get("at") or "", reverse=True)[:limit]
    status = jload(MAIL_DIR / "status.json", {}) or {}
    return {"items": out, "error": err, "unset": unset, "checked": status.get("at") if isinstance(status, dict) else None}


def hivelab_mail():
    return []   # no second mail source in a release


def secrets_view():
    """Names and dates only: no route ever reads a value back."""
    try: files = [f for f in SECRETS.iterdir() if f.is_file() and not f.is_symlink() and SECRET_NAME.fullmatch(f.name)]
    except OSError: return []
    return sorted(({"name": f.name, "at": f.stat().st_mtime} for f in files), key=lambda r: r["name"])


# Cloudflare credentials belong to a root-run broker that holds the only key: a copy in the secrets folder is readable (and writable) by
# every agent, so the broker's owner can't trust it. Cloudflare's scannable formats are a prefix, 40 characters and a
# checksum (cfk_ API key, cfut_ user token, cfat_ account token, cfast_ Access service-token secret); older unprefixed tokens are caught
# by a name that says Cloudflare or CF.
CF_SECRET = re.compile(r"(?<![A-Za-z0-9])cf(?:k|ut|at|ast)_[A-Za-z0-9]{40}")
CF_NAME = re.compile(r"(?:^|[^a-z])(?:cf|cloudflare)(?:[^a-z]|$)|cloudflare", re.I)
ROOT_HELD_SAY = ("Cloudflare keys don't go here: every agent could read them. On the machine, in a terminal, run "
                 "`sudo h2cf-broker-admin set-token` and paste the token there only.")


def root_held_secret(name, value):
    return bool(CF_NAME.search(str(name or "")) or CF_SECRET.search(str(value or "")))


def set_secret(name, value, signer, delete=False):
    name = str(name or "")
    if not SECRET_NAME.fullmatch(name): raise ValueError("a secret's name is letters, digits and . _ -, starting with a letter or digit")
    f, who = SECRETS / name, signer or "this machine"
    if delete:
        if not f.is_file(): raise ValueError("no secret has that name")
        f.unlink(); _CONN_CACHE.clear()   # Settings > Connectors reads which secrets exist: a change from the Secrets section shows there at once
        dash_note(f"Secret `{name}` removed by {who}, in the web app.", "secrets")
        return {"ok": True}
    if not isinstance(value, str) or not value.strip(): raise ValueError("the value is empty")
    if len(value.encode()) > MAX_SECRET: raise ValueError("a secret can be up to 64 KB")
    if root_held_secret(name, value): raise ValueError(ROOT_HELD_SAY)
    SECRETS.mkdir(parents=True, exist_ok=True)
    SECRETS.chmod(0o700)
    had = f.exists()
    write_text_private(f, value.strip() + "\n"); _CONN_CACHE.clear()
    old = "" if had else stale_missing(name)
    dash_note(f"Secret `{name}` {'replaced' if had else 'set'} by {who}, in the web app. It's in `~/.config/hive/secrets/{name}`, mode 600. Don't print it." + old, "secrets")
    return {"ok": True}


def stale_missing(name):
    """Notes that still say what this key is for isn't set up, for the post about the key. From its name only, never its value."""
    try:
        if str(HOME / "core") not in sys.path: sys.path.insert(0, str(HOME / "core"))
        import missing
        lines = missing.say(missing.hits(missing.secret_names(name), str(HOME)))
    except Exception: return ""  # an older core has no missing.py
    return "\n\n" + "\n".join(lines) if lines else ""


def write_text_private(path, text):
    t = path.with_name(f".{path.name}.{os.getpid()}.{threading.get_ident()}")
    fd = os.open(t, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f: f.write(text)
    t.replace(path)


def plans_view():
    out = []
    for d in sorted(PROJECTS.glob("*/")):
        f = d / "goals.md"
        if d.is_symlink() or f.is_symlink() or not PROJECT_NAME.fullmatch(d.name): continue
        try: out.append({"name": d.name, "text": kb_bytes(f, root=PROJECTS).decode(errors="replace").replace("\r\n", "\n")[:MAX_PLAN], "version": str(f.stat().st_mtime_ns)})
        except OSError: out.append({"name": d.name, "text": "", "version": None})
    return out


def save_plan(name, text, version, start, signer):
    """Write ~/projects/<name>/goals.md, refusing if it changed since the page read it: agents edit these too."""
    name = str(name or "")
    if not PROJECT_NAME.fullmatch(name): raise ValueError("a project's name is letters, digits, _ and -")
    if not isinstance(text, str) or not text.strip(): raise ValueError("the plan is empty")
    if len(text.encode()) > MAX_PLAN: raise ValueError("a plan can be up to 128 KB")
    d, f = PROJECTS / name, PROJECTS / name / "goals.md"
    if d.is_symlink() or f.is_symlink(): raise ValueError("that project's plan is a link, so it can't be changed here")
    now_v = str(f.stat().st_mtime_ns) if f.exists() else None
    if now_v != version: raise ValueError("this plan changed since you opened it. Copy your text, reload and try again")
    d.mkdir(parents=True, exist_ok=True)
    try:
        with kb_folder(d, PROJECTS) as dfd: st = kb_write(dfd, "goals.md", text, 0o644)
    except OSError: raise ValueError("that project's folder changed while saving. Copy your text, reload and try again") from None
    res = {"version": str(st.st_mtime_ns)}
    if start: res.update(person_post(f"Plan saved in `~/projects/{name}/goals.md`. Read it and start the work.", signer=signer))
    else: dash_note(f"Plan for `{name}` saved by {signer or 'this machine'}, in the web app. Nothing was started.", "plans")
    return res


# ---------- the Knowledge page: read-only browsing of what the Hive keeps ----------
# Paths are relative to home and always start with one of KB_ROOTS. Nothing here writes; plans are saved by save_plan.
KB_ROOTS = ("kb", "modules", "core", "tools", "projects", "files", "investigations", "archive")
KB_SHELVES = (("kb", "Notes", "What agents learned and wrote down"), ("modules", "Modules", "Extras and shared tools, each with its README"),
              ("modules/bin", "Scripts", "The commands agents run"), ("core", "Core", "The starter, hive and the rules"),
              ("projects", "Projects", "Plans and code, one folder each"), ("files", "Post files", "What was attached to posts"),
              ("investigations", "Investigations", "Longer digs and their evidence"), ("tools", "Tools", "Installed toolchains"), ("archive", "Archive", "Kept from older Hives"))
KB_SKIP = {"node_modules", "__pycache__", "venv", "site-packages"}
KB_WALK_SKIP = {"archive/transcripts"}  # raw session logs, tens of thousands of folders of ids: still open from the shelf, but not walked for names
KB_LINES_SKIP = ("archive/transcripts/raw",)  # those logs are packed (.gz), so a line search never matched one; it still opened all 58,000, read up to 4.5 GB and was cut off at its limit (2026-12-29)
KB_PACKED = ("png jpg jpeg gif webp ico bmp tif tiff heic avif pdf docx xlsx xls pptx odt zip gz tgz bz2 xz zst 7z mp3 m4a wav ogg opus flac mp4 webm mov npz npy parquet onnx db sqlite "
             "3mf glb gds mxl class so pyc wasm woff woff2 ttf otf").split()   # no plain lines in these, yet a line search read 1 GB of them each time, more than the app's memory limit lets it keep. Not step or stl: some are text
KB_DENY = re.compile(r"^id_(rsa|dsa|ecdsa|ed25519)|\.(pem|key|p12|pfx|keystore|jks|gpg|asc|kdbx|env)$|^(web|auth|logins?)\.json$|^hosts\.ya?ml$|^(authorized_keys|known_hosts|htpasswd)$|credential", re.I)
KB_WORDS = re.compile(r"secret|token|passw(or)?d|api[_-]?key", re.I)
KB_CODE = {".py", ".go", ".js", ".mjs", ".ts", ".tsx", ".css", ".md", ".html", ".c", ".h", ".rs"}  # a name like tokens.css is code, not a token
KB_BLOB = re.compile(r"[A-Za-z0-9+/=_-]{40,}")  # a search shows one line, so a key's middle line has none of the marks redact() looks for
KB_IMAGE = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp"}
KB_RAW_MAX = 200 * 1024 * 1024
KB_PAGE_MAX = 20 * 1024 * 1024   # a project's page in the preview, whole: half a page doesn't run. redact() takes a second at this size
# A PDF in the file preview is drawn as page pictures, not in the browser's own viewer (the person, 12011833fefc: a box drawn in the
# viewer had no page and no picture, and lost its outline on a scroll). ?pdf=info gives its pages' sizes, ?pdf=N one page as a PNG.
PDF_PAGES_DIR = HOME / ".cache" / "hive-dash" / "pdf-pages"
PDF_MAX_PAGES = 500
def _pdf_key(f, src=None):
    st = os.fstat(src.fileno()) if src else f.stat(); return hashlib.sha1(f"{f.resolve()}|{st.st_size}|{st.st_mtime_ns}".encode()).hexdigest()[:20]
def _pdf_run(cmd, f, src, *rest, **k):
    """CMD on the PDF: on SRC when the caller holds it open (kb_src), so the file drawn is the one that was looked at, not what its path leads to now."""
    return subprocess.run([*cmd, f"/dev/fd/{src.fileno()}" if src else str(f), *rest], capture_output=True, pass_fds=(src.fileno(),) if src else (), **k)
def pdf_info(f, src=None):
    """{"pages": [[w, h] in points, ...]} for a PDF, the first PDF_MAX_PAGES pages."""
    r = _pdf_run(["pdfinfo", "-f", "1", "-l", str(PDF_MAX_PAGES)], f, src, text=True, timeout=30)
    sizes = [[float(m[1]), float(m[2])] for m in re.finditer(r"^Page\s+\d+ size:\s+([\d.]+) x ([\d.]+)", r.stdout, re.M)]
    if not sizes:
        m = re.search(r"^Pages:\s+(\d+)", r.stdout, re.M)
        if not m: raise ValueError("not a PDF that could be read")
        sizes = [[612.0, 792.0]] * min(int(m[1]), PDF_MAX_PAGES)
    return {"pages": sizes, "v": _pdf_key(f, src)}   # v: the version, which the preview puts in each page's URL so a cached page of an older copy isn't shown
def _pdf_png_at(x):
    """When a kept page was drawn, or 0 when another request deleted it a moment ago: two pages asked for at once both tidy the same folder."""
    try: return x.stat().st_mtime
    except OSError: return 0
def pdf_page_png(f, p, src=None):
    """Page p of a PDF as PNG bytes at 144 dpi, cached by the file's path, size and time."""
    p = int(p)
    if p < 1 or p > PDF_MAX_PAGES: raise ValueError("bad page")
    PDF_PAGES_DIR.mkdir(parents=True, exist_ok=True)
    out = PDF_PAGES_DIR / f"{_pdf_key(f, src)}-{p}.png"
    if not out.exists():
        olds = sorted(PDF_PAGES_DIR.glob("*.png"), key=_pdf_png_at)
        for x in olds[:max(0, len(olds) - 400)]: x.unlink(missing_ok=True)
        tmp = PDF_PAGES_DIR / f".{os.getpid()}-{threading.get_ident()}-{out.stem}"
        _pdf_run(["pdftoppm", "-r", "144", "-f", str(p), "-l", str(p), "-png", "-singlefile"], f, src, str(tmp), timeout=60, check=True)
        os.replace(str(tmp) + ".png", out)
    return out.read_bytes()
KB_TEXT_MAX, KB_LIST_MAX, KB_INDEX_MAX, KB_HITS_MAX = 512 * 1024, 2000, 200000, 200   # the index was full at 40,000: 88,000 of the 98,000 project files weren't in it (2026-12-29)
KB_SEARCH = threading.Semaphore(2)
kb_index_memo = {"t": 0, "items": [], "more": False, "kept": 0}   # kept: when it was last saved
KB_INDEX_KEEP_S = 1800
kb_index_lock = threading.Lock()


def kb_name_ok(n):
    """A file or folder name that may be shown: no dotfiles, nothing named like a key. Code about tokens stays readable."""
    if not n or n.startswith(".") or KB_DENY.search(n): return False
    return not KB_WORDS.search(n) or Path(n).suffix.lower() in KB_CODE


def kb_parts_ok(parts):
    return bool(parts) and parts[0] in KB_ROOTS and all(p not in ("", ".", "..") and kb_name_ok(p) for p in parts)


def kb_path(rel):
    """The real path for a home-relative one, or None. Checks the name asked for and, after following links, where it really is."""
    rel = str(rel or "").strip("/")
    if not rel or len(rel) > 1024 or "\0" in rel or not kb_parts_ok(rel.split("/")): return None
    try:
        real, base = (HOME / rel).resolve(), HOME.resolve()
        if not kb_parts_ok(real.relative_to(base).parts) or not real.exists(): return None
    except (OSError, ValueError, RuntimeError): return None
    return real


def kb_place(fd, p, root=None):
    """OSError unless the open file or folder FD is really at a place the app may show (or anywhere under ROOT). Agents write these folders, so a
    file or folder on the way to P can be swapped for a link after kb_path looked; what is open can't be."""
    at = Path(os.path.realpath(f"/proc/self/fd/{fd}" if os.path.exists("/proc/self/fd") else p))
    try: ok = kb_parts_ok(at.relative_to(HOME.resolve()).parts) if root is None else bool(at.relative_to(root.resolve()).parts)
    except ValueError: ok = False
    if not ok: raise OSError(f"{p} isn't shown here")


def kb_src(p, root=None):
    """P open for reading (bytes), or OSError: only a plain file at a place the app may show, and never waiting on a pipe. ROOT: anywhere in that
    folder, whatever it is called (a project's plan shows under any project name)."""
    if not stat.S_ISREG(os.lstat(p).st_mode): raise OSError(f"{p} is not a plain file")   # before it is opened: opening some devices does something
    fd = os.open(p, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode): raise OSError(f"{p} is not a plain file")
        kb_place(fd, p, root)
        return os.fdopen(fd, "rb")
    except BaseException: os.close(fd); raise


def kb_bytes(p, size=-1, root=None):
    with kb_src(p, root) as f: return f.read(size)


@contextlib.contextmanager
def kb_folder(d, root=None):
    """The folder D held open, for a write: a name made or replaced with dir_fd= on it stays in the folder that was looked at."""
    fd = os.open(d, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC)
    try: kb_place(fd, d, root); yield fd
    finally: os.close(fd)


def kb_write(dfd, name, text, mode):
    """Put TEXT at NAME in the open folder DFD, whole or not at all. Returns its stat."""
    t = f".{name[:100]}.{secrets.token_hex(6)}"   # a new name, never one an agent could have put a link at
    fd = os.open(t, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=dfd)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as o: o.write(text); o.flush(); os.fchmod(fd, mode); st = os.fstat(fd)
        os.replace(t, name, src_dir_fd=dfd, dst_dir_fd=dfd)
    except BaseException:
        try: os.unlink(t, dir_fd=dfd)
        except OSError: pass
        raise
    return st


def kb_is_worktree(d):
    try: return (d / ".git").is_file()
    except OSError: return False


def kb_title(f, text=None):
    """A note's first heading, or the first line of prose, for lists."""
    try:
        if text is None:
            text = kb_bytes(f, 4096).decode(errors="replace")
    except OSError: return ""
    for line in text.splitlines():
        line = line.strip()
        if line and not line.startswith(("---", "```", "<!--", "![")): return redact(line.lstrip("# ").strip())[:160]
    return ""


def kb_kind(f, head):
    suf = f.suffix.lower()
    if suf in KB_IMAGE: return "image"
    if suf == ".pdf": return "pdf"
    if b"\0" in head: return "binary"
    return "md" if suf in (".md", ".markdown") else "text"


def kb_list(p, rel):
    out, more = [], False
    try: found = sorted(os.scandir(p), key=lambda e: e.name.lower())
    except OSError: found = []
    md_titles = sum(e.name.endswith(".md") for e in found) <= 300
    known = {} if md_titles or rel.split("/")[0] != "kb" else {x["path"]: x["title"] for x in kb_map()["notes"]}   # too many to open one by one: the titles "Notes by topic" has already read
    for e in found:
        if not kb_name_ok(e.name) or e.name in KB_SKIP: continue
        if len(out) >= KB_LIST_MAX: more = True; break
        child = f"{rel}/{e.name}"
        real = kb_path(child)
        if not real: continue
        st = real.stat(); row = {"name": e.name, "path": child, "t": int(st.st_mtime)}
        if real.is_dir():
            row["dir"] = True
            if kb_is_worktree(real): row["worktree"] = True
            elif rel in ("modules", "projects"):
                for doc in ("goals.md", "README.md", "readme.md"):
                    if (real / doc).is_file() and kb_path(f"{child}/{doc}"):
                        row["title"] = kb_title(real / doc)
                        if doc == "goals.md": row["plan"] = True
                        break
        else:
            row["size"] = st.st_size
            if md_titles and e.name.endswith(".md"): row["title"] = kb_title(real)
            elif known.get(child): row["title"] = known[child]
        out.append(row)
    out.sort(key=lambda r: (bool(r.get("worktree")), bool(r.get("dir")) and r["name"].startswith("_"), not r.get("plan"), not r.get("dir")))   # drafts and dropped notes last
    return out, more


def kb_doc(p, rel):
    """The note that explains a folder: a project's or module's goals.md, or its README. Anywhere else a goals.md is one note among the others."""
    plan = ("goals.md",) if rel.split("/")[0] in ("projects", "modules") else ()
    for doc in (*plan, "README.md", "readme.md", "README.txt", "README", *(() if plan else ("goals.md",))):
        f = p / doc
        if f.is_file() and kb_path(f"{rel}/{doc}"):
            try: text = kb_bytes(f, KB_TEXT_MAX).decode(errors="replace")
            except OSError: continue
            return {"path": f"{rel}/{doc}", "name": doc, "text": redact(text), "t": int(f.stat().st_mtime), "kind": "text" if doc in ("README", "README.txt") else "md"}
    return None


def kb_linked(name, rel):
    """Notes that name this file."""
    if not shutil.which("grep") or not (HOME / "kb").is_dir(): return []
    try: r = subprocess.run(["grep", "-rlIF", "--include=*.md", "--", name, "kb"], cwd=HOME, capture_output=True, text=True, timeout=3)
    except (OSError, subprocess.SubprocessError): return []
    return [x for x in r.stdout.splitlines() if x != rel and kb_path(x)][:20]


def kb_open(rel):
    """A folder with its listing, or a file ready to read."""
    rel = str(rel or "").strip("/"); p = kb_path(rel)
    if not p: return None
    st = p.stat()
    res = {"path": rel, "name": rel.rsplit("/", 1)[-1], "t": int(st.st_mtime)}
    if p.is_dir():
        res["entries"], res["more"] = kb_list(p, rel)
        res.update(type="dir", doc=kb_doc(p, rel))
        return res
    if not p.is_file(): return None
    try: head = kb_bytes(p, KB_TEXT_MAX)
    except OSError: return None
    kind = kb_kind(p, head[:8192])
    res.update(type=kind, size=st.st_size, linked=kb_linked(p.name, rel) if rel.startswith(("kb/", "modules/", "core/")) else [])
    if kind in ("md", "text"):
        raw = head.decode(errors="replace")
        res.update(text=redact(raw), truncated=st.st_size > KB_TEXT_MAX, version=str(st.st_mtime_ns))
        if st.st_size <= KB_TEXT_MAX and kb_editable(rel, p, head): res["editable"] = True
    return res


KB_NEAR_MAX = 80   # folders looked in for one file


def kb_near(rel, folders):
    """The file an agent named by the end of its path only (`tools/a.py`, in projects/x/boards/b), from FOLDERS, the ones its chat names.
    None when it is in none of them, or when two of them hold different ones: the reader would get the wrong file and not know it."""
    rel, fit = str(rel or "").strip("/"), {}
    for d in dict.fromkeys(str(d).strip("/") for d in folders[:KB_NEAR_MAX]):
        p = kb_path(f"{d}/{rel}") if d and rel else None
        if p and p.is_file(): fit.setdefault(p, f"{d}/{rel}")
    return kb_open(*fit.values()) if len(fit) == 1 else None


KB_ZIP_MAX, KB_ZIP_FILES = 100 * 1024 * 1024, 2000


def kb_zip_add(z, arc, data):
    """One file into a download: text with redact() run over it, an image or PDF as it is, other binaries left out (redact can't see into them)."""
    suf = Path(arc).suffix.lower()
    if suf in KB_IMAGE or suf == ".pdf": z.writestr(arc, data); return True
    if b"\0" in data[:8192]: return False
    try: t = data.decode("utf-8")
    except UnicodeDecodeError: return False
    z.writestr(arc, redact(t)); return True


def kb_download(rel):
    """A file a Markdown page links to (an attachment), ready to download, or None: kb_saved."""
    p = kb_path(str(rel or "").strip("/")); return kb_saved(p) if p else None


def kb_saved(p, name="", root=None, design=False):
    """The file or folder P ready to download, or None: (bytes, file name, content type). name: what it is called, where that isn't P's own; root: the folder it is in, where that isn't the Hive's.
    A folder or a .zip comes as a zip whose text files are redacted, as every text the dash shows; names that kb_name_ok hides
    and binaries other than images and PDFs are left out and listed in LEFT_OUT.txt. A text file comes redacted, an image or PDF as it is.
    design: a board, a model or a chip opened in the viewer (designlist.py). A binary one comes too, as it is, unless there is a key in it."""
    import io, zipfile
    name = re.sub(r"[^A-Za-z0-9_.-]", "_", name or p.name) or "download"
    if p.is_file() and p.suffix.lower() != ".zip":
        if p.stat().st_size > KB_ZIP_MAX: return None
        try: data = kb_bytes(p, root=root)
        except OSError: return None
        suf = p.suffix.lower()
        if suf in KB_IMAGE or suf == ".pdf": return data, name, KB_IMAGE.get(suf) or "application/pdf"
        if design and (b"\0" in data[:8192] or redact(t := data.decode(errors="replace")) == t):   # as it is: a binary, or text with nothing to hide
            with FILES_SCANS: return None if files_hit(data) else (data, name, "application/octet-stream")
        if b"\0" in data[:8192]: return None
        return redact(data.decode(errors="replace")).encode(), name, "text/plain; charset=utf-8"
    buf, left, total = io.BytesIO(), [], 0
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        if p.is_dir():
            n = 0
            for d, dirs, files in os.walk(p):
                dirs[:] = sorted(x for x in dirs if kb_name_ok(x) and x not in KB_SKIP and not os.path.islink(os.path.join(d, x)))
                for f in sorted(files):
                    full = Path(d) / f; arc = full.relative_to(p).as_posix()
                    if not kb_name_ok(f) or full.is_symlink() or not full.is_file(): left.append(arc); continue
                    n += 1; total += full.stat().st_size
                    if n > KB_ZIP_FILES or total > KB_ZIP_MAX: return None
                    try: data = kb_bytes(full)
                    except OSError: left.append(arc); continue
                    if not kb_zip_add(z, arc, data): left.append(arc)
        elif p.is_file():
            name = name[:-4]
            if p.stat().st_size > KB_ZIP_MAX: return None
            try:
                with kb_src(p, root) as raw, zipfile.ZipFile(raw) as src:
                    for i in src.infolist()[:KB_ZIP_FILES + 1]:
                        if i.is_dir(): continue
                        parts = i.filename.split("/")
                        total += i.file_size
                        if total > KB_ZIP_MAX: return None
                        if ".." in parts or any(not kb_name_ok(x) for x in parts if x) or not kb_zip_add(z, i.filename, src.read(i)): left.append(i.filename)
            except (zipfile.BadZipFile, OSError, RuntimeError): return None
        else: return None
        if left: z.writestr("LEFT_OUT.txt", "Left out of this download (binary, or named like a key):\n" + "\n".join(left) + "\n")
    return buf.getvalue(), name + ".zip", "application/zip"


def order_zip(r, cache):
    """What gerber.order() gave as one zip, for send_saved. Each file goes as it is or not at all: with a word of it blacked out it would be another
    board, or another part. Only a note (.md) may have one."""
    import io, zipfile
    total = 0
    def count(n):
        nonlocal total
        total += n
        if total > KB_ZIP_MAX: raise ValueError("these files are over %d MB together" % (KB_ZIP_MAX >> 20))
    def clear(name, data):
        with FILES_SCANS: hit = files_hit(data)
        if hit: raise ValueError(name + " has something in it that looks like a key, so it can't be downloaded")
    def get(x): count(x.stat().st_size); return kb_bytes(x, root=cache if x.is_relative_to(cache) else None)
    def take(name, x):
        data = x.encode() if isinstance(x, str) else get(x); clear(name, data)
        if b"\0" in data[:8192]: return data
        t = data.decode(errors="replace"); u = redact(t)
        if u == t: return data
        if not name.lower().endswith(".md"): raise ValueError(name + " has something in it that looks like a key, so it can't be downloaded")
        return u.encode()
    inner, one, out = io.BytesIO(), r["set"][0], io.BytesIO()
    if len(r["set"]) == 1 and one.suffix.lower() == ".zip": 
        inner = get(one)
        try:
            with zipfile.ZipFile(io.BytesIO(inner)) as z:
                for i in z.infolist():
                    said = "%s in %s" % (i.filename[:80], one.name); parts = [x for x in i.filename.replace("\\", "/").split("/") if x]; count(i.file_size)
                    if not all(kb_name_ok(x) or x == ".DS_Store" or x.startswith("._") for x in parts): raise ValueError(said + " is named like a private file, so it can't be downloaded")
                    if not i.is_dir(): clear(said, z.read(i))
        except (zipfile.BadZipFile, NotImplementedError, RuntimeError, EOFError, zipfile.zlib.error): raise ValueError(one.name + " can't be opened, so it can't be downloaded")
    else:
        with zipfile.ZipFile(inner, "w", zipfile.ZIP_DEFLATED) as z:
            for p in r["set"]: z.writestr(p.name, take(p.name, p))
        inner = inner.getvalue()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(r["inner"], inner)
        for name, x in r["order"]: z.writestr(name, take(name, x))
    return out.getvalue(), re.sub(r"[^A-Za-z0-9_.-]", "_", r["name"]), "application/zip"


# ---------- the Files page (projects/dash-rethink/FILES-SHELL-CONTROL.md part 1): browse the Hive's files and download one ----------
# The Knowledge page's roots and checks (kb_path: KB_ROOTS, KB_DENY, dotfiles, links followed), in four places. Only Projects is
# the person's to change; the rest are read-only here. Full sign-in only (do_GET checks full_signin()), behind the files capability.
FILES_PLACES = (("projects", ("projects",)), ("notes", ("kb",)), ("attachments", ("files",)), ("system", ("core", "modules", "tools", "investigations", "archive")))
FILES_WRITABLE = ("projects",)
# A download is refused when the file holds a key: redact()'s marks without its loose "token = <anything>" form, which in code
# matches lines like token = os.environ[...] (135 of 6331 text files under core, kb and dash, against 19, all fake test keys, for this).
# An unquoted value counts only when it has letters and digits, is 8 or more long and ends the word (export API_KEY=abc123..., password: Hunter2pass).
# Bytes, so it runs on every file, text or not: a key in plain text inside a binary, a PEM saved as .png, UTF-16 text (scanned with its NULs
# taken out). Not inside a compressed or encoded file (.gz, .zip, base64): unpacking them all is more than a download should cost.
FILES_KEY = re.compile(rb"-----BEGIN [A-Z ]*PRIVATE KEY[A-Z ]*-----"
                       rb"|(?:gh[pousr]_|github_pat_|xox[abp]-|\bsk-(?:ant|or|proj|svcacct|admin)-)[\w-]{16,}|\bsk-[A-Za-z0-9]{20,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[\w-]{30,}"
                       rb"|Bearer\s+[A-Za-z0-9+/=_-]{20,}"
                       rb"|(?:api[_-]?key|passw(?:or)?d|secret(?:[_-]access[_-]key)?|token)[\"']?\s*[=:]\s*[\"'][^\s\"']{12,}[\"']"
                       rb"|(?:api[_-]?key|passw(?:or)?d|secret(?:[_-]access[_-]key)?|token)[\"']?[ \t]*[=:][ \t]*(?=[^\s\"']*\d)(?=[^\s\"']*[A-Za-z])[A-Za-z0-9+/=_!@#$%^&*~-]{8,}(?![^\s,;])", re.I)
FILES_SCANS = threading.Semaphore(2)   # scans at once: each reads its file in 4 MB windows, so two cost about 20 MB


def files_row(real, rel, name=None):
    st = real.stat(); d = real.is_dir()
    return {"name": name or real.name, "path": rel, "dir": d, "size": None if d else st.st_size, "mtime": int(st.st_mtime),
            "writable": rel.split("/")[0] in FILES_WRITABLE}


def files_list(rel):
    """{"path", "place", "entries": [{name, path, dir, size, mtime, writable}], "more"} for a folder, the four places for "", or None (refused)."""
    rel = str(rel or "").strip("/")
    if not rel:
        out = []
        for key, roots in FILES_PLACES:
            here = [r for r in roots if kb_path(r) and kb_path(r).is_dir()]
            out.append({"place": key, "roots": [files_row(kb_path(r), r) for r in here], "writable": key == "projects"})
        return {"path": "", "places": out}
    if rel == "system":   # System is a shelf, not a folder: its roots
        return {"path": "system", "place": "system", "entries": [files_row(kb_path(r), r) for r in FILES_PLACES[3][1] if kb_path(r) and kb_path(r).is_dir()], "more": False}
    p = kb_path(rel)
    if not p or not p.is_dir(): return None
    out, more = [], False
    try: found = sorted(os.scandir(p), key=lambda e: e.name.lower())
    except OSError: found = []
    for e in found:
        if e.name in KB_SKIP or not kb_name_ok(e.name): continue
        if len(out) >= KB_LIST_MAX: more = True; break
        real = kb_path(f"{rel}/{e.name}")
        if not real: continue   # a link out of the roots, or to a denied name
        try: out.append(files_row(real, f"{rel}/{e.name}", e.name))
        except OSError: continue
    out.sort(key=lambda r: not r["dir"])
    place = next((k for k, roots in FILES_PLACES if rel.split("/")[0] in roots), "")
    return {"path": rel, "place": place, "entries": out, "more": more}


class FilesNo(Exception):
    """An upload into Projects refused: .code is the HTTP status, the message says why."""
    def __init__(self, code, why): super().__init__(why); self.code = code


def files_put_dest(to, name, replace=False):
    """Where an upload into Projects lands (FILES-SHELL-CONTROL.md, Upload): the folder `to` (projects/<path>) and the cleaned name.
    Refuses (FilesNo) a folder outside Projects or not there, one that links out of Projects, a name like a key's, a link with that
    name, and a file already there unless replace. Checked before a byte is written, and again just before the file lands."""
    to = str(to or "").strip("/"); parts = to.split("/")
    if parts[0] != "projects": raise FilesNo(403, "uploads go into a Projects folder only")
    if len(parts) < 2: raise FilesNo(403, "open a project's folder to upload into it")
    d = kb_path(to)
    if not d or not d.is_dir(): raise FilesNo(403, "that isn't a folder in Projects")
    try: d.relative_to((HOME / "projects").resolve())
    except ValueError: raise FilesNo(403, "that folder links out of Projects")
    safe = re.sub(r"[^A-Za-z0-9_.-]+", "_", Path(str(name or "")).name).lstrip(".-")
    if not safe: raise FilesNo(400, "the file has no usable name")
    if not kb_name_ok(safe): raise FilesNo(403, f"{safe} is named like a key or password, so it isn't uploaded")
    t = d / safe
    if t.is_symlink(): raise FilesNo(403, f"{safe} there is a link, so it isn't replaced")
    if t.is_dir(): raise FilesNo(409, f"a folder named {safe} is there already")
    if t.exists() and not replace: raise FilesNo(409, f"{safe} is there already: ask to replace it")
    return d, safe


def files_put_land(ref, to, replace=False, once=""):
    """Move a finished upload (save_upload / save_chunk's ref) into its Projects folder, checking the place again first. Returns its row.
    Without replace it lands by os.link, which fails if a file of that name appeared since the check (no rename over it)."""
    m = UPLOAD_REF.fullmatch(str(ref)); src = INCOMING / m.group(1) / m.group(2)
    try:
        d, safe = files_put_dest(to, m.group(2), replace)
        tmp = f".upload-{m.group(1)}"
        # The folder is opened once and every step after is relative to that open folder, which is first checked to be the very one
        # files_put_dest checked: a folder on the way swapped for a link since then lands nothing (review 14).
        try: dfd = os.open(d, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        except OSError: raise FilesNo(409, "that folder changed while the file came in; try again")
        try:
            if Path(os.readlink(f"/proc/self/fd/{dfd}")) != d: raise FilesNo(409, "that folder changed while the file came in; try again")
            try:
                if src.stat().st_dev != os.fstat(dfd).st_dev:
                    with open(src, "rb") as a, open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o644, dir_fd=dfd), "wb") as b:
                        shutil.copyfileobj(a, b, 2**20)
                else: os.replace(src, tmp, dst_dir_fd=dfd)
                fd = os.open(tmp, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=dfd)
                try: os.fchmod(fd, 0o644)
                finally: os.close(fd)
                if replace: os.replace(tmp, safe, src_dir_fd=dfd, dst_dir_fd=dfd)
                else:
                    try: os.link(tmp, safe, src_dir_fd=dfd, dst_dir_fd=dfd, follow_symlinks=False)
                    except FileExistsError: raise FilesNo(409, f"{safe} is there already: ask to replace it")
            finally:
                try: os.unlink(tmp, dir_fd=dfd)
                except FileNotFoundError: pass
        finally: os.close(dfd)
    finally: shutil.rmtree(INCOMING / m.group(1), ignore_errors=True)
    rel = f"{str(to).strip('/')}/{safe}"
    row = files_row(d / safe, rel, safe)
    files_landed(once, to, row)
    return row


FILES_LANDED, FILES_LANDED_LOCK = {}, threading.Lock()   # once id -> (when, to, row): a Projects upload landed in the last 10 minutes


def files_landed(once, to, row=None):
    """With row: remember that the upload `once` (the page's own 16-hex id for it) landed as row. Without: that row, if this upload into
    `to` landed already, so a retry whose answer was lost (a 504 from the tunnel) is told it landed instead of "already there"."""
    if not re.fullmatch(r"[0-9a-f]{16}", str(once or "")): return None
    now = time.time()
    with FILES_LANDED_LOCK:
        for k in [k for k, v in FILES_LANDED.items() if now - v[0] > 600]: del FILES_LANDED[k]
        if row is not None:
            if len(FILES_LANDED) < 1000: FILES_LANDED[once] = (now, str(to).strip("/"), row)
            return row
        v = FILES_LANDED.get(once)
        return v[2] if v and v[1] == str(to or "").strip("/") else None


FILES_LAP = 64 * 1024   # windows overlap by this, so a key across two windows is still whole in one


FILES_RUN = re.compile(rb"[\t\n\x0b\x0c\r\x20-\x7e]{12,}")   # a run of ASCII text: every FILES_KEY match is one, 12 characters or more


def files_scan(b):
    """FILES_KEY on these bytes. Mostly text: the bytes as they are. Mostly not (a binary): only its runs of 12 or more ASCII characters,
    joined by newlines, which finds the same keys about 15 times faster (4 MB of random bytes: 0.54 s down to 0.04 s holding the GIL),
    so a big zip neither times out at the tunnel nor stalls the dash. A key with a non-ASCII byte inside it is missed in a binary only."""
    runs = FILES_RUN.findall(b)
    if sum(map(len, runs)) * 2 > len(b): return FILES_KEY.search(b)
    return FILES_KEY.search(b"\n".join(runs))


def files_hit(chunk):
    """True when these bytes hold a key (FILES_KEY), as they are or with NULs taken out (UTF-16 text)."""
    return bool(files_scan(chunk) or (b"\0" in chunk and files_scan(chunk.replace(b"\0", b""))))


def files_key_in(fd, size):
    """True when the open file holds a key, read in overlapping 4 MB windows; None when the scans are all busy for 30 s."""
    win, off, tail = 4 * 1024 * 1024, 0, b""
    if not FILES_SCANS.acquire(timeout=30): return None
    try:
        while off < size:
            b = os.pread(fd, min(win, size - off), off)
            if not b: return False
            off += len(b); chunk = tail + b
            if files_hit(chunk): return True
            tail = chunk[-FILES_LAP:]
        return False
    finally: FILES_SCANS.release()


def files_get(rel):
    """(status, why, open fd, size, name, content type) for one file to download; the caller sends exactly size bytes from fd and
    closes it. Opened once, checked to be the file kb_path resolved (no folder swapped for a link since), scanned and sent from that
    one open file. A file holding a key is refused, not redacted: a download is the file itself, and a changed copy would be worse."""
    rel = str(rel or "").strip("/"); p = kb_path(rel)
    if not p: return 403, "that isn't shown here", None, 0, None, None
    try: fd = os.open(p, os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC | os.O_NONBLOCK)
    except OSError: return 404, "not a file", None, 0, None, None
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode): os.close(fd); return 404, "not a file", None, 0, None, None
        if os.readlink(f"/proc/self/fd/{fd}") != str(p): os.close(fd); return 403, "that isn't shown here", None, 0, None, None
        if st.st_size > KB_RAW_MAX: os.close(fd); return 413, "too big to download here", None, 0, None, None
        hit = files_key_in(fd, st.st_size)
        if hit is None: os.close(fd); return 503, "busy reading other files, try again in a minute", None, 0, None, None
        if hit: os.close(fd); return 403, "this file holds a key or password, so it isn't downloaded", None, 0, None, None
        head, suf = os.pread(fd, 8192, 0), p.suffix.lower()
    except OSError: os.close(fd); return 404, "not a file", None, 0, None, None
    name = re.sub(r"[^A-Za-z0-9_.-]", "_", p.name) or "download"
    ct = KB_IMAGE.get(suf) or ("application/pdf" if suf == ".pdf" else "application/octet-stream" if b"\0" in head else "text/plain; charset=utf-8")
    return 200, "", fd, st.st_size, name, ct

FILES_ZIP_MAX, FILES_ZIP_FILES, FILES_ZIP_DIRS = 500 * 1024 * 1024, 5000, 20000   # a folder past any is refused as a whole: download its files one by one
FILES_ZIP_BUSY = threading.BoundedSemaphore(2)   # zips made at once; a third is told to try again


def files_zip_name(arc):
    """Why a path can't go into a zip as it is, or "": one Windows would read as another place (a backslash or colon), with a control
    character, not UTF-8, or too long."""
    try: n = arc.encode("utf-8")
    except UnicodeEncodeError: return "a name that isn't UTF-8"
    if len(n) > 1024 or any(len(x.encode()) > 255 for x in arc.split("/")): return "a name too long for a zip"
    if "\\" in arc or ":" in arc or any(ord(c) < 32 or ord(c) == 127 for c in arc): return "a name that can't go in a zip"
    return ""


def files_zip_walk(rel):
    """(files, missing, total) for a folder to zip, or (None, why, 0) past the caps: every file kb_name_ok shows (no KB_SKIP or
    KB_WALK_SKIP folders, no folder reached by a link), as (home-relative path, path inside the zip). Links that stay in the roots and
    names a zip can't hold are left out and named in missing as (path inside the zip, why); a link out of the roots isn't named."""
    p = kb_path(rel); files, missing, total, dirs_seen = [], [], 0, 0
    for d, dirs, names in os.walk(p):
        dirs_seen += len(dirs)
        if dirs_seen > FILES_ZIP_DIRS: return None, f"more than {FILES_ZIP_DIRS} folders: download its files one by one", 0
        here = Path(d).relative_to(p).as_posix(); here = "" if here == "." else here + "/"
        keep = []
        for x in sorted(dirs):
            if not kb_name_ok(x) or x in KB_SKIP or f"{rel}/{here}{x}" in KB_WALK_SKIP: continue
            if os.path.islink(os.path.join(d, x)):
                if kb_path(f"{rel}/{here}{x}"): missing.append((here + x + "/", "a link, so not copied"))
                continue
            keep.append(x)
        dirs[:] = keep
        for f in sorted(names):
            if not kb_name_ok(f): continue   # hidden here as in the list: not even named
            full = Path(d) / f; arc = here + f
            if full.is_symlink():
                if kb_path(f"{rel}/{arc}"): missing.append((arc, "a link, so not copied"))   # a link out of the roots isn't named, as the list doesn't show it
                continue
            why = files_zip_name(arc)
            if why: missing.append((arc, why)); continue
            try: total += full.stat().st_size
            except OSError: continue
            files.append((f"{rel}/{arc}", arc))
            if len(files) > FILES_ZIP_FILES: return None, f"more than {FILES_ZIP_FILES} files: download them one by one", 0
            if total > FILES_ZIP_MAX: return None, f"more than {FILES_ZIP_MAX // 2**20} MB: download its files one by one", 0
    return files, missing, total


def files_zip(rel):
    """(status, why, temp file at its start, size, name) for a folder as a zip. Each file goes through files_get, so it is opened once with
    no link followed, checked against kb_path and scanned; a file holding a key is left out and named in MISSING.txt, as are links,
    odd names and files too big or unreadable. Each piece is scanned again as it is copied: a key written in meanwhile fails the whole
    zip, as does the folder growing past the cap. Two zips at most are made at once; the temp file is on disk, not in /tmp."""
    import tempfile, zipfile
    rel = str(rel or "").strip("/"); p = kb_path(rel)
    if not rel or rel == "system" or not p or not p.is_dir(): return 403, "that isn't a folder shown here", None, 0, None
    if not FILES_ZIP_BUSY.acquire(blocking=False): return 503, "two zips are being made already: try again in a minute", None, 0, None
    out = None
    try:
        files, missing, _ = files_zip_walk(rel)
        if files is None: return 413, missing, None, 0, None
        tmp = HOME / ".cache/hive-dash-zip"; tmp.mkdir(parents=True, exist_ok=True)
        out = tempfile.TemporaryFile(prefix="hive-files-zip-", dir=tmp)
        fail, total, used = None, 0, {arc for _, arc in files}
        z = zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, allowZip64=True)
        try:
            for sub, arc in files:
                code, why, fd, size, _, _ = files_get(sub)
                if code == 503: fail = (503, why); break
                if code != 200: missing.append((arc, "holds a key or password" if "key" in why else "too big" if code == 413 else "couldn't be read")); continue
                total += size
                if total > FILES_ZIP_MAX: os.close(fd); fail = (413, f"more than {FILES_ZIP_MAX // 2**20} MB: download its files one by one"); break
                try:
                    when = min(max(time.localtime(os.fstat(fd).st_mtime)[:6], (1980, 1, 1, 0, 0, 0)), (2107, 12, 31, 23, 59, 58))
                    zi = zipfile.ZipInfo(arc, when); zi.compress_type = zipfile.ZIP_DEFLATED
                    with z.open(zi, "w", force_zip64=size > 2**30) as dst:
                        off, tail = 0, b""
                        while off < size:
                            b = os.pread(fd, min(1024 * 1024, size - off), off)
                            if not b or files_hit(tail + b): raise LookupError(arc)
                            dst.write(b); off += len(b); tail = (tail + b)[-FILES_LAP:]
                except LookupError: fail = (409, "a file changed while it was zipped: try again"); break
                finally: os.close(fd)
            if not fail and missing:
                name, n = "MISSING.txt", 2
                while name in used: name, n = f"MISSING-{n}.txt", n + 1
                clean = lambda t: re.sub(r"[\x00-\x1f\x7f]", "?", t.encode("utf-8", "backslashreplace").decode())
                z.writestr(name, "Left out of this zip:\n" + "".join(f"{clean(a)}: {w}\n" for a, w in missing))
        finally: z.close()
        if fail: return fail[0], fail[1], None, 0, None
        size = out.tell(); out.seek(0); f, out = out, None
        return 200, "", f, size, (re.sub(r"[^A-Za-z0-9_.-]", "_", p.name) or "folder") + ".zip"
    except Exception as e:
        print(f"files zip {rel}: {e!r}", file=sys.stderr)
        return 500, "couldn't make the zip", None, 0, None
    finally:
        if out: out.close()
        FILES_ZIP_BUSY.release()


KB_EDIT_ROOTS, KB_EDIT_EXT = ("kb", "projects", "investigations", "modules"), (".md", ".markdown", ".txt")


def kb_editable(rel, p, data):
    """Whether the preview may write this file back: a whole UTF-8 Markdown or text file in notes, projects, investigations or a
    module's docs, reached by no link on the way, with nothing redact() would hide (the page only ever has the redacted text, so
    saving it would lose the secret). data is the file's bytes."""
    try:
        real = p.resolve().relative_to(HOME.resolve()).parts
        raw = data.decode("utf-8")   # strict: a file in another encoding would be rewritten wrong
        q = HOME   # kb_path has already followed links, so look at the name asked for, part by part
        for part in str(rel or "").strip("/").split("/"):
            q = q / part
            if q.is_symlink(): return False
    except (OSError, ValueError, RuntimeError): return False
    return (real[0] in KB_EDIT_ROOTS and p.suffix.lower() in KB_EDIT_EXT and len(data) <= KB_TEXT_MAX
            and os.access(p, os.W_OK) and redact(raw) == raw)


KB_SAVE_NOTED = {}


def kb_save(rel, text, version, signer):
    """Write a file the preview's Edit tab changed, refusing if it changed on disk since the page read it: agents edit these too."""
    rel = str(rel or "").strip("/"); p = kb_path(rel)
    if not p or not p.is_file(): raise KeyError(rel)
    if not isinstance(text, str): raise ValueError("there's no text to save")
    if len(text.encode()) > KB_TEXT_MAX: raise ValueError("a file can be up to 512 KB here")
    if p.stat().st_size > KB_TEXT_MAX: raise ValueError("this file is too big to edit here")
    try: data = kb_bytes(p, KB_TEXT_MAX + 1)
    except OSError: raise KeyError(rel) from None
    if not kb_editable(rel, p, data): raise ValueError("this file can't be edited here (a link, code, not UTF-8, too big, or it holds something hidden)")
    if str(p.stat().st_mtime_ns) != str(version): raise ValueError("this file changed since you opened it. Your text is kept: copy it, reload, and try again")
    if redact(text) != text: raise ValueError("that text looks like it holds a key or password; it isn't saved through the web app")
    try:
        with kb_folder(p.parent) as d: st = kb_write(d, p.name, text, os.stat(p.name, dir_fd=d, follow_symlinks=False).st_mode & 0o777)
    except FileNotFoundError: raise KeyError(rel) from None
    now = time.time()   # one board note per file per 10 minutes: Ctrl+S every few seconds isn't news each time
    if now - KB_SAVE_NOTED.get(rel, 0) > 600:
        KB_SAVE_NOTED[rel] = now
        try: dash_note(f"`~/{rel}` edited by {signer or 'this machine'} in the web app's file preview.", "kb-edits")
        except Exception: pass   # the file is saved; a note that didn't go out mustn't say otherwise
    return {"ok": True, "version": str(st.st_mtime_ns), "t": int(st.st_mtime), "size": st.st_size}


def kb_walk(rel, depth, room):
    """(path, mtime) of the files under rel, nearest first, skipping worktrees and links."""
    start = HOME / rel
    if not start.is_dir() or start.is_symlink(): return []
    out, todo = [], [(start, rel, 0)]
    while todo and len(out) < room:
        d, r, n = todo.pop(0)
        try: found = list(os.scandir(d))
        except OSError: continue
        for e in found:
            if not kb_name_ok(e.name) or e.name in KB_SKIP or e.is_symlink(): continue
            try:
                if e.is_dir(follow_symlinks=False):
                    if n < depth and f"{r}/{e.name}" not in KB_WALK_SKIP and not kb_is_worktree(Path(e.path)): todo.append((Path(e.path), f"{r}/{e.name}", n + 1))
                elif e.is_file(follow_symlinks=False): out.append((f"{r}/{e.name}", e.stat(follow_symlinks=False).st_mtime))
            except OSError: continue
    return out[:room]


def kb_index_read():
    """Walk the shelves into kb_index_memo. The caller holds kb_index_lock."""
    items = []
    for rel, depth in (("kb", 12), ("core", 12), ("modules", 12), ("files", 2), ("investigations", 8), ("archive", 6), ("tools", 2), ("projects", 3)):   # projects last and nearest first: a full index loses only their deepest files
        items += kb_walk(rel, depth, KB_INDEX_MAX - len(items))
    items.sort(key=lambda x: (not x[0].startswith("kb/"), x[0].count("/"), -x[1]))   # the order a search shows, so the first 60 it meets are the best of them all
    kb_index_memo.update(t=time.time(), items=items, more=len(items) >= KB_INDEX_MAX)
    if time.time() - kb_index_memo["kept"] < KB_INDEX_KEEP_S: return
    kb_index_memo["kept"] = time.time(); kb_keep(kb_index_file(), items)


def kb_index_file(): return HOME / ".cache" / "hive-dash" / "file-names.json"
def kb_map_file(): return HOME / ".cache" / "hive-dash" / "notes-map.json"


def kb_keep(f, v):
    """Save a list for the next start, for this user only. One that can't be saved is read anew then, as it was before."""
    tmp = f.with_name(f"{f.name}.{os.getpid()}.tmp")
    try:
        f.parent.mkdir(parents=True, exist_ok=True)
        with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as out: out.write(json.dumps(v))
        os.replace(tmp, f)
    except OSError: tmp.unlink(missing_ok=True)


def kb_drop(f):
    """Delete a saved list: after a wipe it still holds the old names. One that won't go is written over by the next read."""
    try: f.unlink(missing_ok=True)
    except OSError: pass


def kb_index_load():
    """The list the last run saved, stamped old, so the first visits after a restart don't wait for the walk: it took 24 and 38 s on a busy machine
    (2027-01-02). Names the rules leave out today are dropped. False when there is none. The caller holds kb_index_lock."""
    try: items = [(str(p), float(t)) for p, t in json.loads(kb_index_file().read_text())]
    except (OSError, ValueError, TypeError): return False
    ok = {n: kb_name_ok(n) and n not in KB_SKIP for n in {n for p, _ in items for n in p.split("/")}}
    items = [x for x in items if all(ok[n] for n in x[0].split("/")) and not any(x[0].startswith(d + "/") for d in KB_WALK_SKIP)]
    if items: kb_index_memo.update(t=1, items=items, more=len(items) >= KB_INDEX_MAX)
    return bool(items)


def kb_index_again():
    try: kb_index_read()
    finally: kb_index_lock.release()


def lists_warm():
    """Read once at start, so the first visitor doesn't wait for them: every project's folders, which a board's 3D picture asks for (5 s in the first
    opening after a start, 2027-01-01), and the whole board file for the posts to the person. One that can't be read is read when it is asked for."""
    for read in (lambda: designlist_mod().families(), INDEX.refresh):
        try: read()
        except Exception: pass


def live_warm(c, every=8):
    """Who runs, read every 8 s also when no page is open: the first look after a quiet stretch had everything since the last one to catch up with, and a phone
    waited 6.5 and 7.3 s for it before it showed a chat (2026-12-31)."""
    while True:
        try: c.soon(every)
        except Exception: pass
        time.sleep(every)


def kb_index_warm():
    """Read the Knowledge page's lists once at start so the first visit finds them, each stamped old so a visit still looks again and misses no new note.
    The notes map goes first: it is what the page shows and reads in under a second, while the index took 8 s and the history 5 on a busy machine. Behind them
    it kept a visitor 40 s after a restart waiting for 5 s, and one before it was read at start for 23 (2027-01-01)."""
    with kb_index_lock:
        if not kb_index_memo["t"]: kb_index_load()
    t = time.time(); kb_map_load()
    try:
        kb_map()
        with kb_map_lock: kb_map_memo["t"] = 1   # with a saved one, kb_map left the reading to a thread: the walk waits its turn
        print(f"kb_map: first read in {time.time() - t:.1f} s", flush=True)
    except Exception as e: print("kb_map", repr(e)[:300], flush=True)   # the other two are still read
    with kb_index_lock:
        t = time.time(); kb_index_read(); kb_index_memo["t"] = 1; print(f"kb_index: first walk in {time.time() - t:.1f} s", flush=True)
    try: kb_history()   # 5 to 12 s the first time (2026-12-24), under one after that
    except OSError: pass


def kb_index(wait=False):
    """Every file's path and time, for name search and "changed lately". Bounded. Past a minute old it is handed back as it is while a thread reads the new one: the walk takes 3 to 10 s on the machine (40,000 files,
    timed 2026-11-29), and a search that waited on it took that long before showing anything (friction D22). Only the very first read waits,
    and one that waited for another's walk takes that list, old stamp and all, instead of walking again."""
    if time.time() - kb_index_memo["t"] < 60: return kb_index_memo
    if wait or not kb_index_memo["t"]:
        with kb_index_lock:
            if (wait and time.time() - kb_index_memo["t"] >= 60) or not kb_index_memo["t"]: kb_index_read()
    elif kb_index_lock.acquire(blocking=False): threading.Thread(target=kb_index_again, daemon=True).start()
    return kb_index_memo


def kb_home():
    shelves = []
    for rel, label, about in KB_SHELVES:
        p = kb_path(rel)
        if not p or not p.is_dir(): continue
        try: n = len(kb_notes()) if rel == "kb" else sum(kb_name_ok(e.name) and (rel not in ("modules", "projects") or e.is_dir()) for e in os.scandir(p))   # notes as "Notes by topic" counts them, projects and modules by folder
        except OSError: n = 0
        shelves.append({"path": rel, "label": label, "about": about, "n": n})
    busy = [x for x in kb_index()["items"] if x[0].split("/")[0] in ("kb", "modules", "core", "investigations") and x[0].endswith((".md", ".py", ".sh", ".txt", ".json", ".go", ".mjs", ".js"))]
    recent = []
    for path, t in sorted(busy, key=lambda x: -x[1])[:14]:
        f = HOME / path
        recent.append({"path": path, "name": f.name, "t": int(t), "title": kb_title(f) if f.suffix == ".md" else ""})
    return {"shelves": shelves, "recent": recent}


def thread_find():
    """thread_find.py beside this file, loaded once."""
    tf = sys.modules.get("h2_thread_find")
    if not tf:
        spec = importlib.util.spec_from_file_location("h2_thread_find", Path(__file__).with_name("thread_find.py")); tf = importlib.util.module_from_spec(spec); spec.loader.exec_module(tf); sys.modules["h2_thread_find"] = tf
    return tf


SIGNED_MARKS, SIGNED_MARKS_LOCK = [], threading.Lock()
def signed_marks():
    """{post id: "pinned" | "revoked" | "bad"} for /api/signed: signed_marks.py beside this file, one instance kept so the board is read from where it stopped."""
    with SIGNED_MARKS_LOCK:
        if SIGNED_MARKS: m = None
        else:
            spec = importlib.util.spec_from_file_location("h2_signed_marks", Path(__file__).with_name("signed_marks.py")); sm = importlib.util.module_from_spec(spec)
            try: spec.loader.exec_module(sm)
            except ModuleNotFoundError as e:
                if e.name != "signed": raise
                return {}   # a core without signed.py (older than this dash, or a test's throwaway home): no marks, not a dropped request
            m = sm.Marks(BOARD); SIGNED_MARKS.append(m)
    if m:
        def warm():   # the first pass over ~2,000 signed posts takes ~17 s of checking: in a program of its own, or here if that fails, not in the page's polls
            m.apart()
            while True:
                m.marks(); time.sleep(0.05)
                if not m.todo: return
        threading.Thread(target=warm, daemon=True, name="signed-marks").start()
        return {}
    return SIGNED_MARKS[0].marks()


def kb_tagged(q, n=40):
    """A tag: search (tag:site, tag:agent:a1b2c): the posts carrying every tag, newest first, as ranked passages that open their thread.
    Exact, like hive search tag:; None when q has no tag: word."""
    try: posts = thread_find().tagged(q)
    except Exception: return None
    if posts is None: return None
    out = [{"path": "board:" + str(p.get("id", "")), "line": 0, "text": KB_BLOB.sub("[hidden]", redact(" ".join(str(p.get("text", "")).split())[:240])), "title": "",
            "source": "board", "date": str(p.get("at", ""))[:10], "thread": p["thread"], "post": p.get("id")} for p in posts[:n]]
    return {"passages": out, "words": [w for w in q.lower().split() if not w.startswith("tag:")], "total": len(posts), "spelling": None}


KB_LINES_MEMO = {}   # q -> (time, hits, more, KB_LINES_GEN when the scan began): a repeat search within two minutes doesn't scan again
KB_LINES_GEN = [0]   # kb_forget adds one, so a scan that began before a wipe or a put back is never handed out after it


def kb_search(q, part=None):
    """Names first, then lines inside files. A plain string, any case; a hard time limit, and never in worktrees or toolchains.
    A tag: word makes it a tag search (kb_tagged): only posts, no names or lines.
    part="fast" answers with names and ranked passages only (tens of ms), part="lines" with the lines inside files only, so the page
    draws the first at once and fills in the second (the person, 112814589459: "key data displayed and updated fast")."""
    q = str(q or "").strip()[:200]
    if len(q) < 2: return {"q": q, "names": [], "hits": [], "more": False}
    if part == "lines": return {"q": q, **kb_lines(q)}
    tagged = kb_tagged(q)
    if tagged is not None: return {"q": q, "names": [], "hits": [], "more": False, "ranked": tagged}
    ranked = kb_ranked(q)
    ws = q.lower().split(); names = []
    for path, t in kb_index()["items"]:  # never waits on the walk (D22): names up to one walk old, and this search starts the next one
        low = path.lower()  # the index only holds names kb_walk let through, and no links
        if all(w in low for w in ws) and (HOME / path).exists(): names.append({"path": path, "t": int(t)})   # the index may be a walk old: drop what has gone since
        if len(names) >= 60: break
    if part == "fast": return {"q": q, "names": names, "hits": [], "more": False, "ranked": ranked, "lines": "later"}
    return {"q": q, "names": names, "ranked": ranked, **kb_lines(q)}


def kb_lines(q):
    """Lines inside files that hold q, {hits, more[, busy]}. Not in projects/: its 300 GB took 46 s cold, far past the 6 s limit, and
    ranked search already holds the project docs. A finished scan is kept for two minutes."""
    now = time.time()
    got, gen = KB_LINES_MEMO.get(q), KB_LINES_GEN[0]
    if got and now - got[0] < 120 and got[3] == gen: return {"hits": got[1], "more": got[2]}
    if not KB_SEARCH.acquire(timeout=4): return {"hits": [], "more": True, "busy": True}
    hits, more, deadline = [], False, time.time() + 6
    try:
        dirs = [d for d in ("kb", "core", "modules", "investigations", "archive", "files") if (HOME / d).is_dir() and not (HOME / d).is_symlink()]
        skip = sorted(KB_SKIP)
        cmd = (["rg", "--no-config", "--no-ignore-parent", "-FinH", "--no-heading", "--color=never", "--max-count=3", "--max-filesize=1M", "--max-columns=400", *[f"--glob=!{d}" for d in skip], *[f"--glob=!/{d}" for d in KB_LINES_SKIP],
                "--type-add", f"packed:*.{{{','.join(KB_PACKED + [x.upper() for x in KB_PACKED])}}}", "--type-not", "packed", "-j16", "-e", q, "--", *dirs]   # a type leaves files out and never a folder; 16 at once because it waits on the disk (from cold 4.2 s, now 0.9 s; the next search 0.1 s)
               if shutil.which("rg") else ["grep", "-rFinIH", "-m3", *[f"--exclude-dir={d}" for d in skip], "--exclude-dir=.*", *[f"--exclude=*.{x}" for x in KB_PACKED], "-e", q, "--", *dirs])   # grep takes no path here, so it only leaves the packed files closed
        if not dirs: return {"hits": [], "more": False}
        pr = subprocess.Popen(cmd, cwd=HOME, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, errors="replace")
        timer = threading.Timer(6, pr.kill); timer.start()
        try:
            for line in pr.stdout:
                m = re.match(r"([^:\n]+):(\d+):(.*)", line)
                if not m or not kb_path(m[1]): continue
                if len(hits) >= KB_HITS_MAX: more = True; break
                hits.append({"path": m[1], "line": int(m[2]), "text": KB_BLOB.sub("[hidden]", redact(m[3]))[:400]})
            more = more or time.time() > deadline
        finally:
            timer.cancel(); pr.kill(); pr.wait(); pr.stdout.close()
        KB_LINES_MEMO[q] = (time.time(), hits, more, gen)
        while len(KB_LINES_MEMO) > 64: KB_LINES_MEMO.pop(next(iter(KB_LINES_MEMO), None), None)
    except OSError: pass
    finally: KB_SEARCH.release()
    return {"hits": hits, "more": more}


# Ranked search and the notes map. Ranked search reuses kb's own index (~/core/kb.py, SQLite FTS5 under ~/.cache/hive-kb): the same
# passages agents get from `kb find`, with snippets. No kb.py or no index yet: the page falls back to kb_search's plain matches.
kb_tool_memo = {"mod": None, "tried": 0.0, "fresh": 0.0, "busy": False}
kb_map_memo, kb_map_lock = {"t": 0, "v": None, "gen": 0}, threading.Lock()
KB_MAP_WAIT = 1   # seconds a visitor waits for a newer list when there is an older one
KB_GEN_LOCK = threading.Lock()   # held for a moment: a wipe can't fall between "is this still the newest?" and the keeping
KB_TEXTS = {}   # {a note's path: (what its file was, its text)}: about 2 MB for all of them, and on a busy machine reading 1,300 files anew took up to 28 s


def kb_tool():
    """kb.py loaded as a module, or None. Tried again at most once a minute."""
    m = kb_tool_memo
    if m["mod"] or time.time() - m["tried"] < 60: return m["mod"]
    m["tried"] = time.time(); f = HOME / "core" / "kb.py"
    if not f.is_file(): return None
    try:
        spec = importlib.util.spec_from_file_location("h2_kb_tool", f); mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
        m["mod"] = mod
    except Exception: m["mod"] = None
    return m["mod"]


def kb_freshen(mod):
    """Bring kb's index up to date in the background, at most once a minute; a search reads what is there."""
    m = kb_tool_memo
    if m["busy"] or time.time() - m["fresh"] < 60: return
    m["busy"], m["fresh"] = True, time.time()
    def run():
        try:
            c = mod.connect()
            try: mod.refresh(c)
            finally: c.close()
        except Exception: pass
        finally: m["busy"] = False
    threading.Thread(target=run, daemon=True).start()


def kb_searchable(path):
    """A file plain search would look in: kb_path's guards, under the same roots, never in a worktree or a skipped folder."""
    parts = path.split("/")
    if not kb_path(path) or parts[0] not in ("kb", "core", "modules", "investigations", "archive", "files", "projects") or KB_SKIP & set(parts[:-1]): return False
    d = HOME
    for x in parts[:-1]:
        d = d / x
        if kb_is_worktree(d): return False
    return True


KB_LINK_ASK = {"url", "urls", "link", "links", "address"}   # words that say what the reader wants back; a post that gives the address rarely holds them
KB_LINK_THING = {"mockup", "mockups", "prototype", "prototypes", "page", "pages", "site", "website"}   # a page someone made: the search is for its address, and the post that gives it uses the word too
KB_LINK_DAYS = 14


def kb_whole_posts(mod, c, q):
    """The board's posts that hold every word of q, best first. Asking for any of the words read a row or two of each of the thousands of posts
    with "page" in them: 50 MB for one search, 4 to 18 s on a busy disk; this reads about 11 MB (01012039cd2c)."""
    words, phrases = mod.terms(q); words = [w for w in words if w not in mod.NOISE] or words
    rows = mod.rank(c, mod.fts_expr(words, phrases, True, "AND"), 400, " AND doc.source=?", ("board",))
    return mod.rerank(c, mod.hydrate(c, rows), words, None, phrases)


def kb_link_posts(mod, c, q, n=3):
    """The posts of the last two weeks that give a link for q, best first, when q asks for one ("new site preview url"); else []. They go above
    the rest: an old project note often holds the word "url" and an address that has gone (aeadf, 12250826ca37)."""
    ws = q.split(); rest = [w for w in ws if w.lower().strip("?.,:;!'\"") not in KB_LINK_ASK]
    want = {w.lower().strip("?.,:;!'\"") for w in rest} - {""}
    asked = len(rest) < len(ws); thing = bool(want & KB_LINK_THING and want - KB_LINK_THING)   # "hivelab mockup" (a8cb8, 12281433b2ec): four notes about the mockup stood above the post with its address; "hive pulse board page" (af12f, 01011426ad97): the post stood 139th
    if not want or not (asked or thing): return []
    hits = mod.search(c, " ".join(rest), src="board", spell=False)[0] if asked else kb_whole_posts(mod, c, " ".join(rest))   # half the words will do when a link is asked for
    days = {time.strftime("%m-%d", time.localtime(time.time() - 86400 * d)) for d in range(-1, KB_LINK_DAYS + 1)}   # a post's date has no year; -1: it may be on UTC's day
    out = []
    for x in hits:
        if x["score"] < 0.85 * hits[0]["score"] or len(out) >= n: break
        if x["date"] not in days or x["path"] in {o["path"] for o in out}: continue
        r = c.execute("SELECT body FROM fts WHERE rowid=?", (x["id"],)).fetchone()   # None: indexed away since the search
        body = (r and r[0] or "").lower()
        if "://" in body and (2 if asked else 1) * sum(w in body for w in want) >= len(want): out.append(x)   # half its words: "link budget" for an antenna is no ask for an address
    return out


def kb_ranked(q, n=40):
    """kb's best passages for q: [{path, line, title, text, source, date, thread, post}], or None when there is no index to ask."""
    mod = kb_tool()
    if not mod or not os.path.isfile(mod.DB):
        if mod: kb_freshen(mod)
        return None
    kb_freshen(mod)
    try:
        c = mod.connect()
        try:
            if not c.execute("SELECT 1 FROM doc LIMIT 1").fetchone(): return None
            hits, tried, words, total = mod.search(c, q)
            first = kb_link_posts(mod, c, q); given = {x["id"] for x in first}
            out = []
            for x in first + [x for x in mod.diversify(hits, n * 2) if x["id"] not in given]:
                if len(out) >= n: break
                path = x["path"]; thread = post = None
                if path.startswith("board:"):
                    r = c.execute("SELECT title FROM doc WHERE path=?", (path,)).fetchone()
                    thread, post = (r[0] if r else "")[7:], path[6:]
                elif not kb_searchable(path): continue
                text, line = mod.snippet(c, x, words, 240)
                title = "" if thread else kb_title(HOME / path) if path.endswith(".md") else ""
                out.append({"path": path, "line": line, "text": KB_BLOB.sub("[hidden]", redact(text)), "title": title, "source": x["source"],
                            "date": x["date"], "thread": thread, "post": post})
            return {"passages": out, "words": words, "total": total, "spelling": next((t[10:] for t in tried if t.startswith("spelling: ")), None)}
        finally: c.close()
    except Exception: return None


def kb_sources():
    """What ranked search covers: files and passages per source in kb's index."""
    mod = kb_tool()
    if not mod or not os.path.isfile(mod.DB): return []
    try:
        c = mod.connect()
        try: return [{"source": s, "files": n, "t": int(t or 0)} for s, n, t in c.execute("SELECT source, count(*), max(mtime) FROM doc GROUP BY source ORDER BY count(*) DESC")]
        finally: c.close()
    except Exception: return []


KB_LINK = re.compile(r"\]\(([^)\s#]+\.md)(?:#[^)]*)?\)|~/kb/([\w./-]+\.md)|\[\[([\w.-]+)\]\]|`([\w./-]+\.md)`")


KB_LITTLE = frozenset("a an the this that what when where which who why how no not never always only do don dont if in on at of to for from with and or one two new it its is are can before after".split())   # a file name that opens on one of these has no topic there


def kb_topic(rel, prefixes):
    parts = rel.split("/")
    if len(parts) > 2: return parts[1]
    first = re.split(r"[-_.]", parts[-1])[0].lower()
    return first if prefixes.get(first, 0) >= 2 and first not in KB_LITTLE else "general"


def kb_notes():
    """The notes "Notes by topic" shows: path and time."""
    return {rel: t for rel, t in kb_walk("kb", 6, 4000) if rel.endswith(".md") and "/boards-site-pdfs/" not in rel}


def kb_note_text(rel):
    """The text of the note at REL, read again only when its file isn't the one it was."""
    f = HOME / rel; st = os.lstat(f); now = st.st_mtime_ns, st.st_ctime_ns, st.st_size, st.st_ino, st.st_mode
    if (had := KB_TEXTS.get(rel)) and had[0] == now: return had[1]
    gen = kb_map_memo["gen"]; text = kb_bytes(f, KB_TEXT_MAX).decode(errors="replace")
    with KB_GEN_LOCK:
        if gen == kb_map_memo["gen"]: KB_TEXTS[rel] = now, text   # not after kb_forget
    return text


def kb_map():
    """Every note under ~/kb: title, size, time, topic, and the notes it links to. One over a minute old is handed back at once and made anew behind the page; one over an hour old, or from
    the start, goes out marked "old" if the new one takes over KB_MAP_WAIT, and the page asks again (the first visitor waited 13 s for a list that was there, 2027-01-01)."""
    age, v = time.time() - kb_map_memo["t"], kb_map_memo["v"]
    if v and age < 60: return v
    if v:
        if kb_map_lock.acquire(blocking=False):
            def again():
                try: kb_map_read()
                except Exception as e: print("kb_map", repr(e)[:300], flush=True)
                finally: kb_map_lock.release()
            try: threading.Thread(target=again, daemon=True).start()
            except RuntimeError: kb_map_lock.release()
        if age < 3600: return v
        if kb_map_lock.acquire(timeout=KB_MAP_WAIT): kb_map_lock.release()
        t, v = kb_map_memo["t"], kb_map_memo["v"]
        if v: return v if time.time() - t < 3600 else {**v, "old": True}   # none: a note was moved meanwhile, and the old list may name its old place
    with kb_map_lock:   # two at once read the notes once
        return kb_map_memo["v"] if kb_map_memo["v"] and time.time() - kb_map_memo["t"] < 60 else kb_map_read()


def kb_map_read():
    """Put kb_map's answer together. The caller holds kb_map_lock."""
    gen = kb_map_memo["gen"]; notes = kb_notes()
    by_name, by_stem, prefixes = {}, {}, {}
    for rel in notes:
        name = rel.rsplit("/", 1)[-1]; by_name.setdefault(name, rel); by_stem.setdefault(name[:-3].lower(), rel)
        if rel.count("/") == 1: k = re.split(r"[-_.]", name)[0].lower(); prefixes[k] = prefixes.get(k, 0) + 1
    out = []
    for rel, t in notes.items():
        f = HOME / rel
        try:
            text = kb_note_text(rel)
        except OSError: continue
        links = set()
        for m in KB_LINK.finditer(text):
            if m[1]:
                target = m[1][2:] if m[1].startswith("~/") else None
                if target is None:
                    parts = []
                    for part in (rel.rsplit("/", 1)[0] + "/" + m[1]).split("/"):
                        if part == "..": parts and parts.pop()
                        elif part not in ("", "."): parts.append(part)
                    target = "/".join(parts)
            elif m[2]: target = "kb/" + m[2]
            elif m[3]: target = by_stem.get(m[3].lower())
            else: target = by_name.get(m[4].rsplit("/", 1)[-1]) if "/" not in m[4] or m[4].startswith(("kb/", "~/kb/", "history/")) else None
            if target in notes and target != rel: links.add(target)
        out.append({"path": rel, "title": kb_title(f, text), "size": len(text), "t": int(t), "topic": kb_topic(rel, prefixes), "links": sorted(links)})
    back = {}
    for x in out:
        for l in x["links"]: back.setdefault(l, []).append(x["path"])
    for x in out: x["back"] = sorted(back.get(x["path"], []))
    out.sort(key=lambda x: x["path"])
    v = {"notes": out, "sources": kb_sources()}
    for rel in [x for x in list(KB_TEXTS) if x not in notes and not (HOME / x).is_file()]: KB_TEXTS.pop(rel, None)
    with KB_GEN_LOCK:
        if gen == kb_map_memo["gen"]: kb_map_memo.update(t=time.time(), v=v); kb_keep(kb_map_file(), v)   # else a note was moved meanwhile, and this may still name the old place
    return v


def kb_map_load():
    """The notes map the last run saved, stamped old: the first read after a restart took 6 to 19 s on a busy machine, and whoever came then waited for it
    (2027-01-02). None is used if it names a note the rules leave out today."""
    try: v = json.loads(kb_map_file().read_text()); paths = [n["path"] for n in v["notes"]]; v["sources"]
    except (OSError, ValueError, TypeError, KeyError): return
    with KB_GEN_LOCK:
        if paths and not kb_map_memo["v"] and all(kb_name_ok(p) and p not in KB_SKIP for p in {p for x in paths for p in x.split("/")}): kb_map_memo.update(t=1, v=v)


kb_hist_memo, kb_blob_memo, kb_hist_lock = {"t": 0, "head": "", "v": None, "gen": 0, "late": False}, {}, threading.Lock()
KB_STATED = re.compile(r"^Filed (\d{4}-\d\d-\d\d) by ([\w-]+)\.|^## (.+?) \((\d{4}-\d\d-\d\d), ([\w-]+)\)\s*$", re.M)
KB_SUPER = re.compile(r"supersed|replaced by|replaces\b", re.I)
KB_GAP = 1800  # a stretch this long with no backup commit at all is shown as unrecorded


def kb_git(*args, data=None, must=False):
    """What git printed. One that failed or ran out of time gives b"", or with `must` an OSError, so a slow machine isn't taken for an empty history."""
    try: r = subprocess.run(["git", "-C", str(HOME), *args], input=data, capture_output=True, timeout=30); ok = r.returncode == 0
    except (OSError, subprocess.SubprocessError): ok = False
    if must and not ok: raise OSError(f"git {args[0]} didn't answer")
    return r.stdout if ok else b""


def kb_blobs(shas):
    """{sha: (title, lines, [(group, text, superseding line)], [stated])} for note versions, read once each and kept."""
    want = [s for s in dict.fromkeys(shas) if s not in kb_blob_memo]
    if want:
        out, i = kb_git("cat-file", "--batch", data=("\n".join(want) + "\n").encode(), must=True), 0
        while i < len(out):
            nl = out.find(b"\n", i)
            if nl < 0: break
            head = out[i:nl].split(); i = nl + 1
            if len(head) < 3: continue
            n = int(head[2]); text = out[i:i + min(n, KB_TEXT_MAX)].decode(errors="replace"); i += n + 1
            raw = []
            for line in text.splitlines():
                sup = bool(KB_SUPER.search(line))
                for m in KB_LINK.finditer(line): raw.append((m.lastindex, m[m.lastindex], sup))
            stated = []
            for m in KB_STATED.finditer(text):
                stated.append({"day": m[1], "who": m[2], "what": "filed"} if m[1] else {"day": m[4], "who": m[5], "what": redact(m[3])[:120]})
            kb_blob_memo[head[0].decode()] = (kb_title(None, text), text.count("\n") + 1, raw, stated)
    return kb_blob_memo


def kb_resolve(rel, g, v, notes, by_name, by_stem):
    """A link's target note and whether the note wrote its path (documented) or only a name we matched (inferred)."""
    if g == 1:
        if v.startswith("~/"): return v[2:], "doc"
        parts = []
        for part in (rel.rsplit("/", 1)[0] + "/" + v).split("/"):
            if part == "..": parts and parts.pop()
            elif part not in ("", "."): parts.append(part)
        return "/".join(parts), "doc"
    if g == 2: return "kb/" + v, "doc"
    if g == 3: return by_stem.get(v.lower()), "inf"
    if "/" in v and not v.startswith(("kb/", "~/kb/", "history/")): return None, "inf"
    if v.startswith(("kb/", "~/kb/")): return "kb/" + v.split("kb/", 1)[1], "doc"
    return by_name.get(v.rsplit("/", 1)[-1]), "inf"


def kb_note_ok(rel): return rel.startswith("kb/") and rel.endswith(".md") and "/boards-site-pdfs/" not in rel and not rel.startswith("kb/_dropped/")


def kb_history_again():
    try: kb_history_read()
    except OSError: kb_hist_memo["late"] = True   # the next visit reads for itself, so a git that fails is said


def kb_history_keep(gen, head, v):
    if gen == kb_hist_memo["gen"]: kb_hist_memo.update(t=time.time(), head=head, v=v, late=False)   # not after kb_forget: these are the old words
    return v


def kb_history():
    """The notes' history. Past a minute old it is handed back as it is while a thread reads the new one: every backup commit made it
    a 3 to 5 s wait on the machine (2026-12-24)."""
    v = kb_hist_memo["v"]
    if not v or kb_hist_memo["late"]: return kb_history_read()
    if time.time() - kb_hist_memo["t"] < 60: return v
    if not kb_hist_lock.locked(): threading.Thread(target=kb_history_again, daemon=True).start()
    return {**v, "late": True}   # the page asks once more


def kb_history_read():
    """How ~/kb changed, from what was recorded: backup commits (recorded time, minutes apart), `kb file` records
    (exact), dates the notes state themselves (event time, a day), links written in them, and stretches with no record.
    An OSError when git fails or takes too long: nothing is kept, so the next one asks again."""
    with kb_hist_lock:
        if time.time() - kb_hist_memo["t"] < 60 and kb_hist_memo["v"]: return kb_hist_memo["v"]
        gen = kb_hist_memo["gen"]; head = kb_git("rev-parse", "HEAD").strip().decode()
        if head and head == kb_hist_memo["head"] and kb_hist_memo["v"]: return kb_history_keep(gen, head, kb_hist_memo["v"])
        commits, cur = [], None
        for line in kb_git("log", "--reverse", "--format=C %h %ct", "--raw", "-M", "--no-abbrev", "--", "kb", must=bool(head)).decode(errors="replace").splitlines():
            if line.startswith("C "):
                _, h, t = line.split(); cur = {"c": h[:10], "t": int(t), "ch": []}; commits.append(cur)
            elif line.startswith(":") and cur:
                meta, _, paths = line.partition("\t"); m = meta.split(); paths = paths.split("\t")
                if m[1] == "120000": continue
                cur["ch"].append((m[4][0], m[3], paths))
        if not commits:
            v = {"start": None, "now": int(time.time()), "notes": [], "links": [], "gaps": [], "commits": 0}
            return kb_history_keep(gen, head, v)
        start, ever = commits[0]["t"], set()
        for c in commits:
            for k, sha, paths in c["ch"]:
                for p in paths:
                    if kb_note_ok(p): ever.add(p)
        by_name, by_stem, prefixes = {}, {}, {}
        for rel in sorted(ever):
            name = rel.rsplit("/", 1)[-1]; by_name.setdefault(name, rel); by_stem.setdefault(name[:-3].lower(), rel)
            if rel.count("/") == 1: k = re.split(r"[-_.]", name)[0].lower(); prefixes[k] = prefixes.get(k, 0) + 1
        blobs = kb_blobs(sha for c in commits for k, sha, paths in c["ch"] if k != "D" and set(sha) != {"0"})
        notes, live, links, open_ = {}, {}, [], {}

        def note(p):
            return notes.setdefault(p, {"path": p, "topic": kb_topic(p, prefixes), "title": "", "spans": [], "v": [], "moves": [], "filed": [], "stated": [], "pre": False})

        def close(p, t):
            if p in live: note(p)["spans"][-1][1] = t; del live[p]
            for key in [k for k in open_ if k[0] == p]: links[open_.pop(key)]["spans"][-1][1] = t

        def version(p, sha, c):
            n = note(p); b = blobs.get(sha)
            if p not in live: n["spans"].append([c["t"], None]); live[p] = 1
            if not b: n["v"].append([c["t"], None, c["c"]]); return
            n["title"] = b[0] or n["title"]; n["v"].append([c["t"], b[1], c["c"]])
            for s in b[3]:
                if s not in n["stated"]: n["stated"].append(s)
            now = {}
            for g, val, sup in b[2]:
                to, kind = kb_resolve(p, g, val, ever, by_name, by_stem)
                if to in ever and to != p:
                    key = (p, to, kind); now[key] = now.get(key, False) or sup
            for key in [k for k in open_ if k[0] == p and k not in now]: links[open_.pop(key)]["spans"][-1][1] = c["t"]
            for key, sup in now.items():
                if key not in open_:
                    old = next((i for i, x in enumerate(links) if (x["a"], x["b"], x["kind"]) == key), None)
                    if old is None: links.append({"a": key[0], "b": key[1], "kind": key[2], "sup": False, "spans": [], "first": c["c"]}); old = len(links) - 1
                    links[old]["spans"].append([c["t"], None]); open_[key] = old
                links[open_[key]]["sup"] = links[open_[key]]["sup"] or sup

        for i, c in enumerate(commits):
            for k, sha, paths in c["ch"]:
                if k == "R":
                    a, b = paths[0], paths[-1]
                    if kb_note_ok(a):
                        close(a, c["t"]); note(a)["moves"].append({"t": c["t"], "to": b, "c": c["c"], "dropped": b.startswith("kb/_dropped/")})
                    if kb_note_ok(b):
                        version(b, sha, c); note(b)["moves"].append({"t": c["t"], "from": a, "c": c["c"]})
                    continue
                p = paths[-1]
                if not kb_note_ok(p): continue
                if k == "D": close(p, c["t"]); continue
                version(p, sha, c)
                if i == 0: note(p)["pre"] = True
        try:
            for line in (Path(os.environ.get("KB_HOME", HOME)) / ".cache/hive-kb/queries.jsonl").open(errors="replace"):
                try: r = json.loads(line)
                except ValueError: continue
                p = r.get("filed")
                if not isinstance(p, str) or p not in notes: continue
                try: t = int(datetime.fromisoformat(str(r.get("at"))).timestamp())
                except ValueError: continue
                notes[p]["filed"].append({"t": t, "who": redact(str(r.get("who", "")))[:40], "added": bool(r.get("to"))})
        except OSError: pass
        times = [int(x) for x in kb_git("log", "--format=%ct", f"--since={start}", must=True).split()]
        times.sort(); now = int(time.time())
        gaps = []
        for a, b in zip(times, times[1:] + [now]):
            if b - a <= KB_GAP: continue
            if gaps and gaps[-1][1] == a: gaps[-1][1] = b
            else: gaps.append([a, b])
        for n in notes.values(): n["title"] = redact(n["title"]) or n["path"].rsplit("/", 1)[-1]
        v = {"start": start, "now": now, "commits": len(commits), "gap": KB_GAP, "gaps": gaps,
             "notes": sorted(notes.values(), key=lambda n: n["path"]), "links": links}
        kb_history_keep(gen, head, v)
        return v


def delivered_view(days=3):
    """{agent: post ids the inbox hook handed it mid-run}, for read marks on messages. Only files touched lately, and only their ends."""
    out, cut, d = {}, time.time() - days * 86400, STATE / "delivered"
    try: files = [f for f in d.iterdir() if f.is_file() and AGENT_CODE.fullmatch(f.name) and f.stat().st_mtime > cut]
    except OSError: return out
    for f in files:
        try:
            with f.open("rb") as h:
                h.seek(max(0, f.stat().st_size - 8192)); out[f.name] = h.read().decode(errors="replace").split()
        except OSError: pass
    return out


def delivered():
    try: return set((STATE / "delivered" / PERSON).read_text().split())
    except OSError: return set()


USAGE = None  # the one Usage, set by serve(): foci_bytes lays its per-session costs on the foci

def foci_costs(act, usage):
    """Add each focus's AI cost over the last day and week to focus.py's activity, on the thread -> focus map it gives (a run's cost goes to
    the focus of the thread it was started in; a thread in no focus is Misc; a session no start event names is "unknown", in the total
    only). So the card's gauge compares like with like: every figure is a share of the hive's total over the same window."""
    if not isinstance(act, dict) or usage is None: return act
    tag = act.get("threads") or {}
    act["unknown"] = {}
    for w, span in (act.get("windows") or {"day": 86400, "week": 7 * 86400}).items():
        for b in list(act.get("foci", {}).values()) + [act.get("misc"), act.get("total")]:
            if isinstance(b, dict) and isinstance(b.get(w), dict): b[w]["cost"] = 0.0
        act["unknown"][w] = {"cost": 0.0}
        for th, c in usage.by_thread(time.time() - span).items():
            fid = tag.get(th) if th else None
            if not th: act["unknown"][w]["cost"] += c
            elif fid and fid in act.get("foci", {}): act["foci"][fid][w]["cost"] += c
            elif isinstance(act.get("misc"), dict): act["misc"][w]["cost"] += c
            if isinstance(act.get("total"), dict): act["total"][w]["cost"] += c
    return act

def foci_look(v, key, look):
    """The held /api/foci answer `v` with the person's look `look` ({at, start, base, since}: focus.py seen --json) at focus `key`, or at the home (None)."""
    d = json.loads(v)
    if key is None: d["home_seen"] = look
    else:
        for f in d.get("foci") or []:
            if f.get("id") == key: f["seen"] = look
    return json.dumps(d).encode()

_pjmove = []
def pjmove_mod():
    """pjmove.py loaded once (it reads the move notes and project names; its writing runs as its own process)."""
    if not _pjmove:
        spec = importlib.util.spec_from_file_location("pjmove", Path(__file__).with_name("pjmove.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); _pjmove.append(m)
    return _pjmove[0]

_TP = {}   # post id -> {thread, t, reason | line} for posts filed under a track, or (None, when) for one not found yet
def track_post_briefs(ids, chunk=1 << 20):
    """What a track's lane shows of each filed post (R-1205-f): {id: {"thread", "t" (ms), "reason"} or {"thread", "t", "line"} (no reason line:
    its first line of text)}. Filed posts are recent, so the board is read backwards from its end, and only until every new id is found; each
    is read once. One not on the board is tried again after five minutes."""
    now = time.time()
    want = {i for i in ids if i not in _TP or (isinstance(_TP[i], tuple) and now - _TP[i][1] > 300)}
    if want:
        try:
            with open(BOARD, "rb") as f:
                end = f.seek(0, 2); rest = b""
                while want and end > 0:
                    start = max(0, end - chunk); f.seek(start); buf = f.read(end - start) + rest; end = start
                    lines = buf.split(b"\n")
                    rest = lines.pop(0) if start > 0 else b""   # a partial line: joined to the chunk before it
                    for ln in reversed(lines):
                        if not want: break
                        if not any(i.encode() in ln for i in want): continue
                        try: p = json.loads(ln)
                        except ValueError: continue
                        i = str(p.get("id") or "") if isinstance(p, dict) else ""
                        if i not in want: continue
                        want.discard(i)
                        try:   # board times are UTC with no zone mark; a bare fromisoformat reads them as the machine's local time (5 h off)
                            d = datetime.fromisoformat(str(p.get("at")).replace("Z", "+00:00")); t = int((d if d.tzinfo else d.replace(tzinfo=timezone.utc)).timestamp() * 1000)
                        except (ValueError, TypeError): t = 0
                        b = {"thread": p.get("thread") or i, "t": t}
                        if str(p.get("reason") or "").strip(): b["reason"] = str(p["reason"]).strip()[:300]
                        else: b["line"] = next((l.strip() for l in str(p.get("text") or "").splitlines() if l.strip()), "")[:200]
                        _TP[i] = b
        except OSError: pass
        for i in want: _TP[i] = (None, now)
    return {i: _TP[i] for i in ids if isinstance(_TP.get(i), dict)}

# Three background readings of what the page shows as the person's: which asks are ones they put away in other words (core/putaway.py), which
# are over, an agent's to do, optional or another one again (core/asklook.py), and what waits on each (core/front.py). Each has its own switch in core/config.json, off unless true.
ASK_PASS = {"putaway_match": ("putaway.py", "judge", 900), "ask_look": ("asklook.py", "look", 2400), "front_queue": ("front.py", "look", 900)}
_ASKP, _ASKP_L = {k: {"at": 0.0, "busy": False} for k in ASK_PASS}, threading.Lock()
def ask_pass_on(k):
    try: return json.loads((HOME / "core" / "config.json").read_text()).get(k) is True
    except (OSError, ValueError, AttributeError): return False
def ask_pass(k, rows):
    """One pass of each kind at a time, 20 s apart, in a thread of its own; the foci are read again after it, which carry what it found (`same`, `aside`, `front`)."""
    st, (tool, verb, secs) = _ASKP[k], ASK_PASS[k]
    with _ASKP_L:
        if not rows or st["busy"] or time.time() - st["at"] < 20: return False
        st.update(at=time.time(), busy=True)
    def run():
        try: subprocess.run(["nice", "-n", "15", sys.executable, "-I", str(HOME / "core" / tool), verb], input=json.dumps({"asks": rows}), capture_output=True, text=True, timeout=secs, env=child_env())
        except (OSError, subprocess.SubprocessError): pass
        finally: st.update(at=time.time(), busy=False); foci_c.age()   # .t = 0 here made the person's next page wait on a whole read (6 to 20 s on 12-24)
    threading.Thread(target=run, daemon=True).start()
    return True

def putaway_same():
    """{ask id: {key, why}} that core/putaway.py judged to be one the person put away; None when its switch in core/config.json is off."""
    if not ask_pass_on("putaway_match"): return None
    try: v = json.loads((STATE / "putaway.json").read_text())
    except (OSError, ValueError): return {}
    return {i: {"key": r["key"], "why": r.get("why") or ""} for i, r in v.items() if isinstance(r, dict) and r.get("key")} if isinstance(v, dict) else {}

def asks_aside():
    """{ask id: {fold, why, of}}: what core/asklook.py folds, and (fold null) what it lists below the rest; None when its switch is off."""
    if not ask_pass_on("ask_look"): return None
    v = core_json("asklook.py", "aside", timeout=20)
    return v if isinstance(v, dict) else {}

_FRONT = {}   # the last answer: a read that failed keeps the order as it was
def front_ranks():
    """{ask id: {at: [step, worth], what, by}}: what core/front.py says waits on each ask, which orders the list; None when its switch is off."""
    if not ask_pass_on("front_queue"): return None
    v = core_json("front.py", "ranks", timeout=20)
    if isinstance(v, dict): _FRONT["v"] = v
    return _FRONT.get("v", {})

def foci_bytes():
    """core/focus.py json: the foci (labels, hand-written summaries, to-do, lint) the home's cards are built from (2026-11-07),
    with each one's share of the hive's runs, posts and cost over the last day and week (activity: focus.py's counts, the costs from Usage here)."""
    out = core_json("focus.py", "json", timeout=20)
    if isinstance(out, dict) and out.get("activity"): out["activity"] = foci_costs(out["activity"], USAGE)
    if isinstance(out, dict): out["retired"] = foci_retired({str(f.get("id")) for f in out.get("foci") or []})   # E201g: the focus page's Retired list, to bring one back
    if isinstance(out, dict):   # merges, splits and renames: each project's history, old names, and where a merged one went (pjmove.py)
        try: out["moves"] = pjmove_mod().for_page({str(f.get("id")) for f in out.get("foci") or []}, HOME)
        except Exception as e: out["moves"] = {"error": str(e)[:200]}
        for x in out.get("retired") or []:
            m = (out["moves"].get("merged") or {}).get(x["id"])
            if m: x["merged_into"] = {"id": m["to"], "name": next((f.get("name") for f in out.get("foci") or [] if f.get("id") == m["to"]), m.get("to_name")), "move": m["move"]}
    if isinstance(out, dict) and (same := putaway_same()) is not None: out["same"] = same
    if isinstance(out, dict) and (aside := asks_aside()) is not None: out["aside"] = aside
    if isinstance(out, dict) and (front := front_ranks()) is not None: out["front"] = front
    if isinstance(out, dict):   # R-1205-f: posts filed under a track (hive post --track) get what the lane shows: their chat, time and result line
        tps = [p for f in out.get("foci") or [] for t in f.get("tracks") or [] for p in t.get("posts") or [] if isinstance(p, dict) and p.get("post")]
        br = track_post_briefs([str(p["post"]) for p in tps])
        for p in tps:
            b = br.get(str(p["post"]))
            if b: p.update(b)
    if not isinstance(out, dict) and foci_c.v: return foci_c.v  # a read that failed keeps the last good list: an empty one reads as "no such focus" on every focus page
    return json.dumps(out if isinstance(out, dict) else {"foci": [], "tags": {}, "error": "focus.py gave nothing"}).encode()
FOCI_KEPT = STATE / "foci-page.json"

class FociHeld(CachedStale):
    """The /api/foci answer, also kept on disk: after a restart the last one goes out at once while a fresh one is read behind it (the first
    page then waited 5 to 9 s, eight times in the night of 12-27). The file never outlives a change made here: .t = 0 and patch() remove it,
    and the next read behind the page writes it again. It is written outside the lock, so a slow disk holds up no request."""
    EVERY, kept_at, gen = 60, 0, 0

    @property
    def t(self): return self._t
    @t.setter
    def t(self, x):
        first = "_t" not in self.__dict__; self._t = x
        if x == 0 and not first: self.drop()   # the first is __init__'s, before anything was read

    def drop(self):
        self.gen += 1; self.kept_at = 0
        try: FOCI_KEPT.unlink(missing_ok=True)
        except OSError: pass

    def patch(self, fn):
        super().patch(fn); self.drop()

    def refresh(self):
        was = self.v; super().refresh()
        gen, v, at = self.gen, self.v, self.t
        if v is was or at <= 1 or time.time() - self.kept_at < self.EVERY: return   # the same object: the read failed and foci_bytes gave back the list it had, which may be from before a change
        try:
            d = json.loads(v)
            if d.get("error") or not d.get("foci"): return
            write_private(FOCI_KEPT, {"at": at, "v": d}); self.kept_at = time.time()
        except (OSError, TypeError, ValueError, AttributeError): return
        if gen != self.gen: self.drop()   # a change landed while this was written: what is on disk may predate it

    def start(self):
        """At the app's start: hold the last run's answer (under a day old) and read a fresh one behind it."""
        try:
            k = json.loads(FOCI_KEPT.read_text())
            if 0 <= time.time() - k["at"] < 86400 and isinstance(k["v"]["foci"], list) and k["v"]["foci"]:
                with self.lock:
                    if self.v is None: self.v, self.t = json.dumps(k["v"]).encode(), 1
        except (OSError, ValueError, TypeError, KeyError): pass
        threading.Thread(target=self.get, daemon=True).start()

foci_c = FociHeld(foci_bytes, 20)  # stale, not Cached: at nice 15 focus.py took 2 to 9 s on a cold read, and every page that opened then waited on it (design round 2026-11-09)

def ladder_rows():
    """Each focus's open rung and counts, from core/goals.py (5 to 20 s on a busy machine), by row name, after the time that read began. The 30-minute
    summary carries the same fields and lags while agents tick rungs, so the Work page's Next comes from here. A read that failed keeps the last good
    rows and their time."""
    at, d = time.time(), core_json("goals.py", "--json", timeout=60)
    if not isinstance(d, dict): return ladder_c.v
    return at, {r["name"]: {k: r.get(k) for k in ("rung", "rungs_done", "rungs_left")} for r in d.get("rows", []) if isinstance(r, dict) and r.get("name")}

    f = HOME / "needs-you.json"
    if not f.exists(): return b'{"absent": true}'  # needs_you.py writes it, atomically, every 30 min
    raw = f.read_bytes()
    try:
        d = json.loads(raw); at, live = ladder_c.get()
        if at <= f.stat().st_mtime: live = {}   # read before this summary was written (nobody had the page open for a while): its own rungs are newer
        for st in d.get("states") or []:
            if isinstance(st, dict) and st.get("key") in live: st.update(live[st["key"]])
        return json.dumps(d).encode() if live else raw
    except (ValueError, AttributeError): return raw
ladder_c = CachedStale(ladder_rows, 60); ladder_c.v, ladder_c.t = (0, {}), 1   # starts from no rows, so nobody waits, not even the first after a restart: the summary's own rungs show until the read is in

AWAY = {}   # core/away.py, loaded once

def closed_asks():
    """Ids of the posts whose ask is over (`hive foryou close`, or aged out), as core/away.py closed_for_yous reads them, so a new rule there counts here too."""
    try:
        if "m" not in AWAY:
            spec = importlib.util.spec_from_file_location("h2_away", HOME / "core" / "away.py"); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); AWAY["m"] = m
        m = AWAY["m"]; m.CLOSED = STATE / "for-you-closed.jsonl"
        return set(m.closed_for_yous()) - {""}
    except (OSError, ImportError, SyntaxError, AttributeError): return set()   # no core, or one caught mid-edit: nothing is hidden


def over_asks():
    """Ids of the For you lines that are over: closed by hand, or taken off the person's list by the core's judge (needs_you.py writes those every half hour)."""
    try: judged = json.loads((STATE / "for-you-over.json").read_text()).get("over") or []
    except (OSError, ValueError, AttributeError): judged = []
    return sorted(closed_asks() | {str(i) for i in judged})


def inbox_view(limit=200, brief=False):
    """Posts addressed to the person, newest first. "read" means handed over, by this page or by the door: both use the door's
    file (~/.hive/delivered/person), so what's been read in one isn't handed over again in the other.
    brief: what the desktop app polls for each Hive (projects/hive-app/goals.md, App layer): the unread count and, per post, only
    id, thread, thread name, time, read and the first 120 characters."""
    INDEX.refresh()
    seen, shut = delivered(), closed_asks()
    items = [{**p, "read": p["id"] in seen, "answered": INDEX.answered.get(p["thread"], "") > str(p.get("at", "")), "closed": p["id"] in shut} for p in INDEX.mine]
    out = items[-limit:][::-1]
    if brief:
        names = thread_names()
        out = [{"id": p["id"], "thread": p["thread"], "name": names.get(p["thread"], ""), "at": p.get("at"), "read": p["read"], "text": p["text"][:120]} for p in out]
    return {"unread": sum(not x["read"] for x in items), "items": out}


def mark_read(ids=None):
    """Mark posts as handed over to the person. ids None: all of them."""
    INDEX.refresh()
    mine = {p["id"] for p in INDEX.mine}
    new = [i for i in (mine if ids is None else ids) if i in mine and i not in delivered()]
    if not new: return 0
    d = STATE / "delivered"; d.mkdir(parents=True, exist_ok=True)
    with (d / PERSON).open("a") as f:
        fcntl.flock(f, fcntl.LOCK_EX); f.write("".join(i + "\n" for i in new))
    return len(new)


# ---------- setup left before Finish, opened in a desktop app too old to say so itself (projects/hive-app/SETUP-REMIND.md, "Hives already out") ----------
# Apps before 0.3.3 have no setup reminder, and nothing but the person updates an app, but they show a notice for each new unread post in
# this inbox, and a Hive updates itself. So the Hive puts one note in the brief inbox, once ever, a day after it first saw such an app ask
# while setup was unfinished. It isn't a post: nothing goes on the board, no agent starts and nothing leaves this computer.
SETUP_NOTE_APP = (0, 3, 3)      # the first app with its own reminder
SETUP_NOTE_AFTER = 24 * 3600
SETUP_NOTE_HOLD = 3 * 86400     # so long the note waits for a moment with no page open; after that it goes anyway
SETUP_NOTE_FOR = 300            # it stays in the inbox so long, then the app's unread count drops back
SETUP_NOTE_GAP = 200            # the app asks every 60 s; a longer gap may be a new launch, whose first answer gives a count and no notice
_setup_note_lock, _setup_note_seen = threading.Lock(), {"at": 0.0, "run": 0}


def setup_note(agent, looking=False, now=None):
    """The note as a brief inbox item, or None. agent: the asking app's User-Agent; looking: a page of this Hive is open and visible."""
    m = re.search(r"(?:^|\s)Hive/(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?=[\s-]|$)", agent or "", re.A)
    if not m or "Electron/" not in agent or tuple(map(int, m.groups())) >= SETUP_NOTE_APP: return None
    if (settings_raw() or {}).get("setup_done") is not False: return None
    now, f = now or time.time(), STATE / "setup-note.json"
    with _setup_note_lock:
        seen = _setup_note_seen
        seen["run"] = seen["run"] + 1 if 0 <= now - seen["at"] <= SETUP_NOTE_GAP else 1
        seen["at"] = now
        v = jload(f, {}) or {}
        if not isinstance(v, dict): v = {}
        since, shown = (x if type(x := v.get(k)) in (int, float) and 0 < x <= now else 0 for k in ("since", "shown"))
        if v.get("shown"):
            if not shown or now - shown > SETUP_NOTE_FOR: return None
        else:
            wait = now - since if since else 0
            if since and (wait < SETUP_NOTE_AFTER or seen["run"] < 3 or (looking and wait < SETUP_NOTE_AFTER + SETUP_NOTE_HOLD)): return None
            if since: shown = now
            try:   # kept before it is given: a Hive that can't write the mark says nothing, rather than say it again and again
                STATE.mkdir(parents=True, exist_ok=True); t = f.with_suffix(".tmp"); t.write_text(json.dumps({"since": since or now, **({"shown": now} if since else {})})); t.replace(f)
            except OSError: return None
            if not since: return None
    return {"id": "setup-note", "thread": "", "name": "Your Hive is waiting for you", "at": datetime.fromtimestamp(shown, timezone.utc).isoformat(timespec="seconds"), "read": False,
            "text": "Its setup isn't finished yet. Click to pick up where you left off."}


def with_setup_note(view, limit, *a):
    n = setup_note(*a)
    return {"unread": view["unread"] + 1, "items": [n, *view["items"]][:limit]} if n else view


# ---------- phone alerts (phone.py): an ntfy line, with no words from the reply unless the person turns that on when a post for the person goes unread ----------
def _phone():
    spec = importlib.util.spec_from_file_location("hive_phone", Path(__file__).resolve().with_name("phone.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    return m

PHONE = _phone().PhoneAlert(STATE / "phone-alert.json")


def phone_link(headers):
    """The address the person is using right now, if a phone could open it: not loopback or a bare LAN name. Sent as the tap-through link."""
    host = (headers.get("host") or "").strip().lower()
    if not host or host.split(":")[0] in ("localhost", "127.0.0.1", "[::1]", "::1") or "." not in host.split(":")[0]: return ""
    proto = "http" if headers.get("x-forwarded-proto") == "http" else "https"
    return f"{proto}://{host}/"


def phone_do(what, headers):
    INDEX.refresh()
    latest = max((str(p.get("at") or "") for p in INDEX.mine), default="")
    if what == "on": return PHONE.set_on(True, link=phone_link(headers), latest=latest)
    if what == "off": return PHONE.set_on(False)
    if what == "topic": return PHONE.new_topic(latest)
    if what in ("runs-on", "runs-off"):
        ends = _phone().person_run_ends(jlines(LOG, 512 * 1024))
        return PHONE.set_runs(what == "runs-on", latest=max((str(e.get("at") or "") for e in ends), default=""))
    if what in ("preview-on", "preview-off"): return PHONE.set_preview(what == "preview-on")   # E208
    if what == "test": PHONE.test(); return {**PHONE.view(), "tested": True}
    raise ValueError("on, off, test, topic, runs-on, runs-off, preview-on or preview-off")


# ---------- Web Push (module conn-webpush): the browser list and its checks live there. An install without that module has no such switch ----------
def _webpush():
    mods = Path(__file__).resolve().parent.parent   # `hive module add reach` puts it inside modules/reach
    f = next((p for d in ("reach/conn-webpush", "conn-webpush") if (p := mods / d / "webpush_subs.py").exists()), None)
    if not f: return None
    spec = importlib.util.spec_from_file_location("hive_webpush_subs", f); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    return m


def webpush_view():
    m = _webpush()
    return m.view(HOME) if m else {"available": False}


def tailnet_nodes(web):
    """The Tailscale devices let in right now (web.json tailnet.nodes)."""
    t = web.get("tailnet") if isinstance(web, dict) and isinstance(web.get("tailnet"), dict) else {}
    return {n for n in t.get("nodes") or [] if isinstance(n, str) and n} if isinstance(t.get("nodes"), list) else set()


def webpush_do(d, headers, tailnet=False):
    """tailnet: admit() let this request in as one of the owner's Tailscale devices. Its subscription is kept with that device's id, so
    turning the device off ends its notifications too (push_forget, E462)."""
    m = _webpush()
    if not m: raise ValueError("push isn't set up here")
    if d.get("do") == "check":   # is this browser still on the list? One whose device was turned off still holds its own half and would say "On"
        return {**m.view(HOME), "known": any(isinstance(s, dict) and s.get("endpoint") == d.get("endpoint") for s in m.Store(m.state_dir(HOME)).load())}
    if not tailnet or d.get("do") != "subscribe": return m.act(HOME, d, phone_link(headers))
    xff = headers.get_all("X-Forwarded-For") or []; w = ts_whois(xff[0].strip()) if len(xff) == 1 else None
    if not w: raise ValueError("Tailscale couldn't say which device this is. Try again")
    kw = {"node": w[0]} if "node" in inspect.signature(m.act).parameters else {}   # an older conn-webpush keeps no device; push_forget then goes by the address
    out = m.act(HOME, d, phone_link(headers), **kw)
    if w[0] not in tailnet_nodes(web_cfg()):   # turned off while this was being saved: set_tailnet writes web.json first and forgets second, so one of the two sees the other
        m.Store(m.state_dir(HOME)).remove(d["subscription"]["endpoint"]); raise ValueError("this device was just turned off")
    return out


def push_forget(nodes, hosts=()):
    """Drop the push subscriptions of every Tailscale device that isn't in `nodes`. One saved with no device (before E462) can't be told apart,
    so it goes when its address is in `hosts`. A browser on this computer or on the outside address has neither, and stays."""
    m = _webpush()
    if not m: return
    store = m.Store(m.state_dir(HOME))
    for s in store.load():
        if not isinstance(s, dict): continue
        node = s.get("node")
        if (node not in nodes) if node else urllib.parse.urlsplit(str(s.get("link") or "")).netloc.lower() in hosts: store.remove(s.get("endpoint"))


def phone_watch():
    while True:
        time.sleep(5)
        try:
            if PHONE.view()["on"]:
                INDEX.refresh(); PHONE.tick(list(INDEX.mine[-50:]), delivered())
                PHONE.tick_runs(_phone().person_run_ends(jlines(LOG, 512 * 1024)))
        except Exception: pass


# ---------- config: settings, modules, signing in ----------
_cfg_lock = threading.Lock()


def agents_cap(c):
    """How many agents may work at once: max_agents (core/admission.py; 0 is off) or the older max_sessions (core/starter.py), the smaller when both are set. None: no limit."""
    return min((v for v in (c.get("max_agents"), c.get("max_sessions")) if type(v) is int and v > 0), default=None)


def config_view():
    c = cfg()
    try: style = ANSWER_STYLE.read_text(errors="replace")
    except OSError: style = ""
    return {**{k: c.get(k) for k in ("max_sessions", "keeper_every_s", "keeper_idle_s", "usage_stop_pct", "auto_update", "update_every_s", "update_pace", "max_budget_usd", "max_daily_usd")}, "max_agents": agents_cap(c), "spend_today": spend_today(),
            "answer_style": style.strip(), "memory": memory_view(c), "default_model": default_model_view()}


# E39b (projects/everyday MEMORY.md): Settings › Everyday › About you. core/memory.py is the only writer of ~/memory.md; the dash reads it with
# memory.read and deletes through `memory.py forget` run as the person (HIVE_NAME=person: memory.py refuses a run with none). Off is config.json "memory": "off", which memory.py reads.
MEMORY_FILE = HOME / "memory.md"


def memory_mod():
    """core/memory.py, or None on a core without it (the block then says memory isn't on this Hive)."""
    src = HOME / "core" / "memory.py"
    if not src.is_file(): return None
    import importlib.util
    try:
        spec = importlib.util.spec_from_file_location("h2_core_memory", src); mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
        return mod
    except Exception: return None


def memory_view(c=None):
    mem = memory_mod()
    if mem is None: return {"available": False}
    c = cfg() if c is None else c
    on = str(c.get("memory", "on")).lower() not in ("off", "false", "0", "no")   # as memory.is_off
    items = mem.read(MEMORY_FILE)
    try: INDEX.refresh(); have = {str(t) for t in INDEX.threads}
    except Exception: have = None
    meta, names = thread_meta(), thread_names() or {}
    for i in items:
        th = i["chat"]
        i["title"] = (meta.get(th) or {}).get("title") or names.get(th) or None
        i["gone"] = th != "settings" and have is not None and th not in have   # the dash has no chat delete: a chat with no posts left is gone
    return {"available": True, "on": on, "items": items}


def memory_forget(ids):
    """Delete lines (a list of ids) or all of them ("all"), through memory.py as the person."""
    r = subprocess.run([sys.executable, "-I", str(HOME / "core" / "memory.py"), "forget", *(["--all"] if ids == "all" else ids)],
                       env={**child_env(), "HIVE_NAME": "person"}, capture_output=True, text=True, timeout=30, stdin=subprocess.DEVNULL)
    if r.returncode: raise ValueError((r.stderr or r.stdout).strip().removeprefix("memory: ")[:300] or "memory couldn't be changed")


# E33 (projects/everyday): the person's standing word on how they want answers, from Settings › Everyday. Its own file, not config.json: free text.
# The starter adds it to every new agent's instructions (core starter.py system_for) and rebuilds the warm agent when it changes.
ANSWER_STYLE = HOME / "answer-style.md"
ANSWER_STYLE_MAX = 2000


def spend_today():
    """Dollars the Hive's runs spent today (UTC), from the cost on each run's end in log.jsonl; 0 where core has no spend.py."""
    try:
        sys.path.insert(0, str(HOME / "core")); import spend
        return spend.spend_on(HOME / "log.jsonl")
    except Exception: return 0.0


def set_config(d):
    """The few settings the app changes, in core/config.json (the starter reads it every poll). Everything else in it stays."""
    new = {}
    if "max_agents" in d:
        v = d["max_agents"]
        if v is not None and (type(v) is not int or not 1 <= v <= 200): raise ValueError("agents at once is a whole number from 1 to 200, or none")
        new["max_agents"] = v or 0; new["max_sessions"] = None   # 0 and not a missing key, which an update would fill with the release's 8; the older cap would hold beside it
    elif "max_sessions" in d:   # the older cap: a page or a script from before max_agents
        v = d["max_sessions"]
        if v is not None and (type(v) is not int or not 1 <= v <= 200): raise ValueError("the session limit is a whole number from 1 to 200, or none")
        new["max_sessions"] = v
    if "keeper_every_s" in d:
        v = d["keeper_every_s"]
        if type(v) is not int or not (v == 0 or 600 <= v <= 7 * 86400): raise ValueError("the keeper's pace is off, or 10 minutes to 7 days")
        new["keeper_every_s"] = v
    if "usage_stop_pct" in d:
        v = d["usage_stop_pct"]
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not 1 <= v <= 100: raise ValueError("the usage stop is 1 to 100")
        new["usage_stop_pct"] = v
    if "max_budget_usd" in d:
        v = d["max_budget_usd"]
        if v is not None and (isinstance(v, bool) or not isinstance(v, (int, float)) or not 0 < v < 10000): raise ValueError("the most one run may spend is a number of dollars above 0, or none")
        new["max_budget_usd"] = v
    if "max_daily_usd" in d:
        v = d["max_daily_usd"]
        if v is not None and (isinstance(v, bool) or not isinstance(v, (int, float)) or not 0 < v < 100000): raise ValueError("the most the Hive may spend in a day is a number of dollars above 0, or none")
        new["max_daily_usd"] = v
    if "auto_update" in d:
        if type(d["auto_update"]) is not bool: raise ValueError("auto_update is on or off")
        new["auto_update"] = d["auto_update"]
    if "update_every_s" in d:
        v = d["update_every_s"]
        if type(v) is not int or not 300 <= v <= 7 * 86400: raise ValueError("how often to look for a release is 5 minutes to 7 days")
        new["update_every_s"] = v
    if "update_pace" in d:
        if d["update_pace"] not in ("every", "daily"): raise ValueError("how often to update is every release or about once a day")
        new["update_pace"] = d["update_pace"]; new["update_pace_chosen"] = True  # install.sh drops a "daily" nobody chose
    if "memory_on" in d:
        if type(d["memory_on"]) is not bool: raise ValueError("memory is on or off")
        new["memory"] = None if d["memory_on"] else "off"   # on is the default: the key goes away
    forget = None
    if "memory_forget" in d:
        forget = d["memory_forget"]
        if forget != "all" and not (isinstance(forget, list) and 0 < len(forget) <= 60 and all(isinstance(x, str) and re.fullmatch(r"[0-9a-f]{6}", x) for x in forget)):
            raise ValueError("delete names memory lines by id, or all")
        if memory_mod() is None: raise ValueError("memory isn't on this Hive's core yet")
    style = None
    if "answer_style" in d:
        style = d["answer_style"]
        if not isinstance(style, str): raise ValueError("how you want answers is text")
        style = style.replace("\r\n", "\n").strip()
        if len(style) > ANSWER_STYLE_MAX: raise ValueError(f"how you want answers fits in {ANSWER_STYLE_MAX} characters")
    def put_style():  # after everything else in the request has saved, so a refused request changes nothing
        if style is None: return
        if style: write_text_private(ANSWER_STYLE, style + "\n")
        else: ANSWER_STYLE.unlink(missing_ok=True)
    if not new and style is None and forget is None: raise ValueError("nothing to change")
    # A delete goes first: memory.py may still refuse it (a line already gone), and then the switch and the rest stay as they were.
    if forget is not None: memory_forget(forget)
    if not new: put_style(); return config_view()
    with _cfg_lock:
        c = jload(HOME / "core" / "config.json")
        if not isinstance(c, dict): raise ValueError("core/config.json can't be read")
        c.update(new)
        for k in ("max_budget_usd", "max_daily_usd", "memory"):
            if k in c and c[k] is None: c.pop(k, None)
        t = HOME / "core" / f".config.json.{os.getpid()}.{threading.get_ident()}"
        t.write_text(json.dumps(c, indent=2) + "\n"); t.replace(HOME / "core" / "config.json")
    put_style()
    return config_view()


# E34 (projects/everyday): Settings › Download my chats. One zip, a folder per chat: chat.md (plain text, the messages in order) and its files.
EXPORT_FILES_MAX = 500 * 2**20   # files past this are listed in chat.md but left out of the zip, so the download stays sane


EXPORT_LOCK = threading.Lock()   # one export at a time: each is a full pass over the board and a temp file the size of the zip


def export_name(s, n=40):
    """A name that is safe as one folder or file name on every system: letters (any script), digits, - and _ only."""
    import unicodedata
    return re.sub(r"[^\w]+|_+", "-", unicodedata.normalize("NFC", s)).strip("-")[:n].strip("-") or "chat"


def export_file(z, src, arc, left):
    """Copy one of the person's files into the zip, at most left bytes. The bytes come from one open handle, so a swap after
    the checks can't put another file in: no symlinks, a regular file under ~/files, one link only (a hard link could be to anything)."""
    try:
        real = Path(os.path.realpath(src))
        if not real.is_relative_to(HOME_FILES.resolve()) or Path(src).is_symlink(): return "gone"
        fd = os.open(real, os.O_RDONLY | os.O_NOFOLLOW)
    except (OSError, ValueError): return "gone"
    with os.fdopen(fd, "rb") as f:
        st = os.fstat(f.fileno())
        if not stat.S_ISREG(st.st_mode) or st.st_nlink > 1: return "gone"
        if st.st_size > left: return "over"
        with z.open(arc, "w") as w: shutil.copyfileobj(_Capped(f, st.st_size), w)   # no more than was checked, even if it grows
    return st.st_size


class _Capped:
    def __init__(self, f, n): self.f, self.n = f, n
    def read(self, k=-1):
        if self.n <= 0: return b""
        b = self.f.read(self.n if k is None or k < 0 else min(k, self.n)); self.n -= len(b); return b


def export_zip(out):
    """Write the zip of every chat on the board into the binary file out."""
    import zipfile
    threads, order = {}, []
    with BOARD.open(errors="replace") as f:
        for ln in f:
            try: p = json.loads(ln)
            except ValueError: continue
            if not isinstance(p, dict): continue
            th = str(p.get("thread") or p.get("id") or "")
            if not th: continue
            if th not in threads: threads[th] = []; order.append(th)
            threads[th].append(p)
    meta, names, left, now = thread_meta(), thread_names() or {}, EXPORT_FILES_MAX, datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    plain = lambda t: re.sub(r"^reply to message [0-9a-f]+:\s*", "", re.sub(r"^(?:[ \t]*@[\w.-]+[,:]?[ \t]+)+", "", t), flags=re.I)   # the words, without the routing (as the chat shows them)
    used, day = set(), lambda a: str(a)[:10] if re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(a)[:10]) else "undated"
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        index = []
        for th in order:
            posts = threads[th]
            first = next((p for p in posts if p.get("from") == PERSON), posts[0])
            title = str((meta.get(th) or {}).get("title") or names.get(th) or " ".join(plain(str(first.get("text", ""))).split())[:70] or th)
            base = f"{day(posts[0].get('at', ''))} {export_name(title)}"
            while base.lower() in used: base += "-" + export_name(th, 12)
            used.add(base.lower()); taken = {"chat.md"}
            lines = [f"# {title}", "", f"Chat {th}, {len(posts)} messages. Exported {now}.", ""]
            for p in posts:
                who = "You" if p.get("from") == PERSON else "Agent " + str(p.get("from")) if re.fullmatch(r"[a-z][0-9a-f]{4}", str(p.get("from") or "")) else str(p.get("from") or "?")
                at = str(p.get("at", ""))[:16].replace("T", " ")
                text = str(p.get("text", "")); m = re.match(r"\(edited message (\S+): this version replaces it\..*?\)\n", text)
                if m: text = text[m.end():]   # the note is for the agent; the reader gets a mark instead
                if p.get("from") == PERSON: text = plain(text)
                lines += ["---", f"{who} · {at} UTC" + (f" (edited, replaces {m.group(1)})" if m else ""), "", text.rstrip()]
                for fl in p.get("files") or []:
                    if not isinstance(fl, dict): continue
                    name = re.sub(r"[^\w.-]", "_", str(fl.get("name") or "file")).lstrip(".")[-80:] or "file"
                    leaf = f"{re.sub(r'[^0-9A-Za-z]', '', str(p.get('id', '')))[:12]}-{name}"
                    while leaf.lower() in taken: leaf = "x" + leaf
                    got = export_file(z, str(fl.get("path", "")), f"{base}/{leaf}", left)
                    if isinstance(got, int): left -= got; taken.add(leaf.lower()); lines.append(f"[file: {leaf}]")
                    else: lines.append(f"[file: {name}, " + ("not in this download: the download's size limit was reached]" if got == "over" else "gone]"))
                lines.append("")
            z.writestr(f"{base}/chat.md", "\n".join(lines))
            index.append(f"{base}/chat.md  ({len(posts)} messages)")
        try:   # E39b: what the chats remember about the person (Settings › Everyday › About you), as the file is
            with MEMORY_FILE.open("rb") as f: mem = f.read(64 * 1024)
        except OSError: mem = None
        if mem is not None: z.writestr("memory.md", mem)
        z.writestr("README.txt", f"Your chats, exported {now}. One folder per chat: chat.md is the chat as plain text, oldest message first, with its files beside it."
                   + (" memory.md holds what your chats remember about you (Settings › Everyday › About you)." if mem is not None else "") + "\n\n" + "\n".join(index) + "\n")



# hive-app 7e2 (DESIGN-many-hives.md): Settings › Projects. One project out as a zip to the browser's Downloads, or one brought in from a zip,
# on hive export / hive import (core/projmove.py, which makes every check). Each runs as a job the page asks after: a big project can take longer
# than one request may last through the tunnel (100 s), and only one runs at a time.
PROJ_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,63}")   # projmove's NAME
PROJ_OUT = STATE / "project-exports"
PROJ_JOBS, PROJ_LOCK = {}, threading.Lock()
PROJ_KEEP = 3600       # a finished export can be downloaded again for an hour, then its zip goes
PROJ_TIMEOUT = 3 * 3600
PROJ_FRESH = []        # set by serve: what to call when a project came in, so the projects list reads it at once
# R-1114-m (the person, post 11141355cf9e): Settings › Package logs. One checked zip of the agents' logs (transcripts, board, events) over a
# span, made by `hivelog pack` (modules/hivelog: secrets masked, then scanned again). It runs as one of these jobs: a day's pack takes minutes.
HIVELOG_BIN = HOME / ".local" / "bin" / "hivelog"
HEAVY_BIN = HOME / ".local" / "bin" / "heavy"
LOG_SPANS = (1, 6, 24, 72, 168)   # hours back from now the page offers
LOG_LINES = 12                    # gaps and warnings shown on the page; the zip's manifest has them all
# R-1203-q: a span too big for this Hive is refused before it starts, with its size named. On the machine a day held 34 GB of transcripts
# (pack copies each one whole): the pack ran 23 minutes, wrote 11 GB and peaked at 4.4 GB of memory before it was stopped.
LOG_MAX = 2 * 10**9               # bytes of transcripts one pack may copy; less when the disk has under three times that free
LOG_SIZES = {"t": 0.0, "v": None} # `hivelog size`'s last answer {hours: bytes}; the sweeper keeps it fresh, so a click needn't wait for the scan
LOG_SIZES_AGE = 2700              # older than this, a click runs the scan itself (up to a minute and a half on a cold disk)


def proj_sweep():
    """Forget jobs finished over an hour ago, with their zips, and any zip folder a dash that stopped left behind. Under PROJ_LOCK."""
    for k, j in list(PROJ_JOBS.items()):
        if j["state"] != "running" and time.time() - j.get("end", time.time()) > PROJ_KEEP:
            del PROJ_JOBS[k]
            if j.get("dir"): shutil.rmtree(j["dir"], ignore_errors=True)
    try: kept = [x for x in PROJ_OUT.iterdir() if x.name not in PROJ_JOBS]
    except OSError: kept = []
    for x in kept: shutil.rmtree(x, ignore_errors=True)


def proj_view(j):
    return {k: j[k] for k in ("id", "do", "state", "error", "name", "lines", "file", "size", "t", "hours", "complete") if k in j}


def logs_done(j, r, out):
    """What `hivelog pack` said, as the page shows it. It exits 2 when the pack is NOT COMPLETE: a gap (a log it couldn't read) still
    gives a zip, with the gaps named; a secret its last scan still found (LEAK) means no zip is offered at all."""
    home = lambda t: t.replace(str(HOME), "~")
    if r.returncode not in (0, 2) or not out or out[-1] not in ("COMPLETE", "NOT COMPLETE"):
        err = (r.stderr.strip().splitlines() or out or [""])[-1]
        # the tool's own words, framed so the page can say the frame in its language (design pass 2026-12-04 #8)
        return j.update(state="failed", error=short("hivelog stopped with this error: " + home(re.sub(r"^hivelog:\s*", "", err)), 400) if err.strip() else "it stopped without saying why")
    if any(x.startswith("LEAK:") for x in out):
        return j.update(state="failed", error="its last check still found something that looks like a secret, so no zip is offered; ask an agent to look at hivelog's pack")
    z, folder = j["dir"] / (j["name"] + ".zip"), j["dir"] / j["name"]
    if z.is_symlink() or not z.is_file(): raise OSError("the pack didn't make its zip")
    shutil.rmtree(folder, ignore_errors=True)   # the zip holds it all; the folder was only its source
    head = re.sub(r"\s*->.*$", "", out[0])     # "packed 12 sessions, 340 files, 5 secrets masked"
    notes = [home(re.sub(r"^(GAP|WARN): ", lambda m: "Missing: " if m.group(1) == "GAP" else "Note: ", x)) for x in out if x.startswith(("GAP:", "WARN:"))]
    # lines of one shape (17 runs still running, a run of unreadable transcripts) are one line, the first of them and a count: a wall of
    # near-identical lines hid the one that differed (design pass 2026-12-04 #7)
    shape = lambda x: re.sub(r"[0-9a-f]{6,}|\d+", "#", re.sub(r"^(\w+): (run \S+ \(.*\) has no transcript in the package|\S+ was still running when packed).*", lambda m: m.group(1) + (": run, no transcript" if m.group(2).startswith("run ") else ": still running"), x))
    groups = {}
    for x in notes: groups.setdefault(shape(x), []).append(x)
    rows = [(g[0], len(g)) for g in groups.values()]
    left = sum(n for _, n in rows[LOG_LINES:])
    more = [f"and {left} more, listed in the zip's manifest"] if left else []
    j.update(state="done", lines=[head[:1].upper() + head[1:] + "."] + [short(x, 260) + (f", and {n - 1} more like it" if n > 1 else "") for x, n in rows[:LOG_LINES]] + more,
             file=z.name, size=z.stat().st_size, path=z, complete=out[-1] == "COMPLETE")


def logs_sizes(fresh=False):
    """{hours: bytes} a pack of each offered span would copy, from `hivelog size` (no sync, no lock, file sizes only). None when it
    can't say (no hivelog, one too old to have `size`, a timeout) and has no answer from the last 6 hours: then a pack isn't
    refused for its size."""
    if not fresh and LOG_SIZES["v"] and time.time() - LOG_SIZES["t"] < LOG_SIZES_AGE: return LOG_SIZES["v"]
    old = LOG_SIZES["v"] if LOG_SIZES["v"] and time.time() - LOG_SIZES["t"] < 6 * 3600 else None   # a missed refresh keeps the last answer
    if not os.access(HIVELOG_BIN, os.X_OK): return old
    # not through heavy: it reads only file sizes and first lines, in a few MB, and heavy's quick lane can queue past the timeout
    cmd = ["nice", "-n", "10", str(HIVELOG_BIN), "size", "--spans", ",".join(map(str, LOG_SPANS))]
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, env=child_env(), cwd=str(HOME), timeout=120, stdin=subprocess.DEVNULL)
        v = {int(k): int(n) for k, n in json.loads(r.stdout.strip().splitlines()[-1]).items()} if r.returncode == 0 else None
    except (OSError, ValueError, IndexError, AttributeError, TypeError, subprocess.TimeoutExpired): v = None
    if v: LOG_SIZES.update(t=time.time(), v=v)
    return v or old


def logs_guard(hours):
    """Refuse a span holding more than this Hive can pack at once, naming its size and the longest span that fits. Only on a fresh
    scan: the kept answer can be 45 minutes old, from before a big session ended or before hivelog learned to pack less."""
    v = logs_sizes()
    if not v or v.get(hours) is None: return
    try: free = shutil.disk_usage(PROJ_OUT if PROJ_OUT.is_dir() else STATE).free
    except OSError: free = None
    cap = LOG_MAX if free is None else min(LOG_MAX, free // 3)
    if v[hours] <= cap: return
    if time.time() - LOG_SIZES["t"] > 120:
        v = logs_sizes(fresh=True)
        if not v or v.get(hours) is None or v[hours] <= cap: return
    gb = lambda b: f"{max(b, 10**8) / 1e9:.1f}"
    head = f"that span holds about {gb(v[hours])} GB of transcripts here, more than this Hive can pack at once ({gb(cap)} GB at most)"
    fits = [h for h in LOG_SPANS if h < hours and v.get(h) is not None and v[h] <= cap]
    if fits: raise ValueError(f"{head}; pick a span of {fits[-1]} hour{'' if fits[-1] == 1 else 's'} or less")
    even = f", and even the last hour holds {gb(v[1])} GB" if hours != 1 and v.get(1) is not None else ""   # not "the hour ... even the hour"
    raise ValueError(f"{head}{even}; ask an agent to pack only the threads you need with hivelog")


def proj_run(j, cmd, after=None):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, env=child_env(), cwd=str(HOME), timeout=PROJ_TIMEOUT, stdin=subprocess.DEVNULL)
        out = [ln for ln in r.stdout.splitlines() if ln.strip()]
        if j["do"] == "logs": logs_done(j, r, out)
        elif r.returncode or not out:
            err = (r.stderr.strip().splitlines() or ["it stopped without saying why"])[-1]
            err = re.sub(r"^hive (export|import): ", "", err).replace("; bring it in under another name with --as NEW", "; give it another name in the Name box")   # the page's box, not the CLI flag
            j.update(state="failed", error=short(err.replace(str(HOME), "~"), 400))
        elif j["do"] == "export":
            z = Path(out[-1])
            if z.parent != j["dir"] or z.is_symlink() or not z.is_file(): raise OSError("the export didn't make its zip")
            j.update(state="done", lines=out[:-1], file=z.name, size=z.stat().st_size, path=z)
        else:
            j.update(state="done", lines=out[:-1], name=Path(out[-1]).name)
            for fn in PROJ_FRESH: fn()
    except subprocess.TimeoutExpired: j.update(state="failed", error=f"it took over {PROJ_TIMEOUT // 3600} hours and was stopped")
    except (OSError, ValueError) as e: j.update(state="failed", error=short(str(e).replace(str(HOME), "~"), 400))
    finally:
        if after: after()
        j["end"] = time.time()
        if j["state"] == "running": j.update(state="failed", error="it stopped without saying why")
        if j["state"] != "done" and j.get("dir"): shutil.rmtree(j["dir"], ignore_errors=True)


def proj_start(d):
    """POST /api/project-job {do: "export", name} or {do: "import", ref (from /api/upload), as}: starts the job, returns it.
    An import refused before it starts drops its upload too: the page sends the zip again with each try."""
    try: return proj_start1(d)
    except ValueError:
        m = UPLOAD_REF.fullmatch(d.get("ref")) if d.get("do") == "import" and isinstance(d.get("ref"), str) else None
        if m: shutil.rmtree(INCOMING / m.group(1), ignore_errors=True)
        raise


def proj_sweeper():
    """Every ten minutes: an export nobody came back for goes after its hour, even if nobody asks about jobs again. And every half
    hour, how big each span of logs is, so Package logs can refuse one too big at once."""
    while True:
        if time.time() - LOG_SIZES["t"] > LOG_SIZES_AGE - 900: logs_sizes(fresh=True)   # read-only scan of file sizes, every half hour
        time.sleep(600)
        with PROJ_LOCK: proj_sweep()


def proj_start1(d):
    do = d.get("do")
    if do not in ("export", "import", "logs"): raise ValueError("do: export, import or logs")
    if do == "logs":
        hours = d.get("hours", 24)
        if type(hours) is not int or hours not in LOG_SPANS: raise ValueError("hours: one of " + ", ".join(map(str, LOG_SPANS)))
        with PROJ_LOCK: busy = any(j["state"] == "running" for j in PROJ_JOBS.values())
        if not busy: logs_guard(hours)   # outside the lock: on a cold cache the scan can take a minute
    with PROJ_LOCK:
        proj_sweep()
        busy = next((j["do"] for j in PROJ_JOBS.values() if j["state"] == "running"), None)
        if busy: raise ValueError("logs are already being packed; try again when it's done" if busy == "logs" else "a project is already being exported or brought in; try again when it's done")
        jid = secrets.token_hex(8)
        j = {"id": jid, "do": do, "state": "running", "t": time.time()}
        if do == "logs":
            if not os.access(HIVELOG_BIN, os.X_OK): raise ValueError("this Hive can't pack logs: the hivelog module isn't installed")
            t0 = datetime.fromtimestamp(time.time() - hours * 3600, timezone.utc)
            name = f"hive-logs-{datetime.now(timezone.utc):%Y%m%d-%H%M}-{hours}h"
            PROJ_OUT.mkdir(parents=True, exist_ok=True, mode=0o700)
            j.update(name=name, hours=hours, dir=PROJ_OUT / jid); j["dir"].mkdir(mode=0o700)
            cmd = [str(HIVELOG_BIN), "pack", "--from", t0.strftime("%Y-%m-%dT%H:%M:%SZ"), "--out", str(j["dir"] / name)]
            if os.access(HEAVY_BIN, os.X_OK): cmd = [str(HEAVY_BIN), "timeout", str(PROJ_TIMEOUT - 60)] + cmd   # a week of transcripts is big: through the memory gate
            after = None
        elif do == "export":
            name = d.get("name")
            if not isinstance(name, str) or not PROJ_NAME.fullmatch(name) or (PROJECTS / name).is_symlink() or not (PROJECTS / name).is_dir():
                raise ValueError("there's no project by that name")
            PROJ_OUT.mkdir(parents=True, exist_ok=True, mode=0o700)
            j.update(name=name, dir=PROJ_OUT / jid); j["dir"].mkdir(mode=0o700)
            cmd, after = [str(HIVE_BIN), "export", name, "--to", str(j["dir"])], None
        else:
            ref, new = d.get("ref"), d.get("as") or None
            m = UPLOAD_REF.fullmatch(ref) if isinstance(ref, str) else None
            if not m: raise ValueError("send the zip first (/api/upload)")
            up = INCOMING / m.group(1)
            z = up / m.group(2)
            if z.is_symlink() or not z.is_file(): raise ValueError("that upload isn't here any more; send the zip again")
            if new is not None and (not isinstance(new, str) or not PROJ_NAME.fullmatch(new) or new.endswith(".lock")):
                raise ValueError("a project name is letters, digits and . _ - (up to 64), starting with a letter or digit")
            cmd = [str(HIVE_BIN), "import", str(z)] + (["--as", new] if new else [])
            after = lambda: shutil.rmtree(up, ignore_errors=True)   # the upload is used once, whatever happened
            if new: j["name"] = new
        PROJ_JOBS[jid] = j
    threading.Thread(target=proj_run, args=(j, cmd, after), daemon=True).start()
    return proj_view(j)


def proj_job(jid):
    with PROJ_LOCK:
        proj_sweep()
        j = PROJ_JOBS.get(jid) if isinstance(jid, str) else None
        if not j: raise KeyError(jid)
        return j

# The hive's name and logo, from Settings. Only how this app looks: nothing else reads them, and agents keep their names.
BRAND = STATE / "brand.json"
BRAND_LOGO = STATE / "brand-logo"
LOGO_MAX = 2 * 2**20
NAME_MAX = 40


def logo_type(b):
    """The picture's type from its bytes, never from the name it came with. None if it isn't one we show."""
    if b.startswith(b"\x89PNG\r\n\x1a\n"): return "image/png"
    if b.startswith(b"\xff\xd8\xff"): return "image/jpeg"
    if b[:6] in (b"GIF87a", b"GIF89a"): return "image/gif"
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP": return "image/webp"
    if re.match(rb"(?:\xef\xbb\xbf)?\s*(?:<\?xml[^>]*>\s*|<!--.*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg[\s>]", b[:8192], re.S): return "image/svg+xml"
    return None


def brand_view():
    """What /api/app carries on every route. logo is an address that changes with the file, so a new one shows at once and an old one can be cached."""
    d = jload(BRAND)
    name = d.get("name") if isinstance(d, dict) else None
    try: logo = f"/api/brand/logo?v={BRAND_LOGO.stat().st_mtime_ns}"
    except OSError: logo = None
    return {"name": name if isinstance(name, str) and name else None, "logo": logo}


def set_brand(d):
    """{name}: a name, or empty for the default. {logo: null}: back to no logo."""
    if "name" not in d and d.get("logo", 0) is not None: raise ValueError("nothing to change")
    if "name" in d:
        v = d["name"]
        if v is not None and not isinstance(v, str): raise ValueError("the name is text")
        v = " ".join((v or "").split())
        if len(v) > NAME_MAX: raise ValueError(f"the name can be up to {NAME_MAX} characters")
        if any(not c.isprintable() for c in v): raise ValueError("the name has characters that can't be shown")
        STATE.mkdir(parents=True, exist_ok=True)
        t = STATE / f".brand.json.{os.getpid()}.{threading.get_ident()}"
        t.write_text(json.dumps({"name": v}) + "\n"); t.replace(BRAND)
    if "logo" in d and d["logo"] is None: BRAND_LOGO.unlink(missing_ok=True)
    return brand_view()


def set_logo(b):
    if not logo_type(b): raise ValueError("a logo has to be a PNG, JPEG, GIF, WebP or SVG picture")
    STATE.mkdir(parents=True, exist_ok=True)
    t = STATE / f".brand-logo.{os.getpid()}.{threading.get_ident()}"
    t.write_bytes(b); t.replace(BRAND_LOGO)
    return brand_view()


STARTER_HUNG_S = 600  # a live starter's heartbeat this old is a hung loop: down
def starter_up():
    try: beat = (STATE / "starter.json").stat().st_mtime
    except OSError: return False
    try:  # a clean stop (SIGTERM) leaves ~/.hive/starter.stopped, which the next start removes: down at once, not after the heartbeat's minute
        if (STATE / "starter.stopped").stat().st_mtime >= beat: return False
    except OSError: pass
    alive = False
    try:  # a crash (SIGKILL, OOM) leaves no mark, but starter.lock holds the pid: gone means down now, not after the minute (a slow loop is still up)
        pid = int((STATE / "starter.lock").read_text().strip())
        if b"starter.py" not in Path(f"/proc/{pid}/cmdline").read_bytes(): return False
        alive = True
    except FileNotFoundError as e:
        if e.filename and str(e.filename).startswith("/proc/"): return False
    except (OSError, ValueError): pass  # no lock, or a second starter waiting on it emptied the file, or no /proc: the heartbeat decides
    # A live starter in one slow pass (109.8 s at 21:27 on 12-14) saves its heartbeat only when the pass ends; the minute's test then showed
    # "Paused" with Resume and the "isn't running" band (the person, 12142128d4e8). With its pid alive it is up until STARTER_HUNG_S.
    return time.time() - beat < (STARTER_HUNG_S if alive else 60)  # the door's test


def starter_do(what):
    """Start or stop the service that starts agents. Stopping it lets running agents finish their turn."""
    if what not in ("start", "stop", "restart"): raise ValueError("start, stop or restart")
    try: r = subprocess.run(["systemctl", "--user", what, "hive-starter"], capture_output=True, text=True, timeout=30, env=child_env())
    except (OSError, subprocess.SubprocessError) as e: raise ValueError(f"no systemd here: run python3 ~/core/starter.py ({type(e).__name__})")
    if r.returncode: raise ValueError(short(r.stderr, 300) or f"systemctl {what} failed")


def update_view():
    """What Settings shows about releases: update.py's own record, and whether it's running now (it holds this lock)."""
    st = jload(STATE / "update.json", {})
    if not isinstance(st, dict): st = {}
    running = False
    try:
        with open(STATE / "update.lock", "a") as f:
            try: fcntl.flock(f, fcntl.LOCK_SH | fcntl.LOCK_NB)
            except OSError: running = True
    except OSError: pass
    tag = st.get("tag")
    if not tag and INSTALLED.exists():  # the timer hasn't run yet on a fresh install
        try: tag = subprocess.run(["git", "-C", str(HOME / "core"), "describe", "--tags", "--abbrev=0"], capture_output=True, text=True, timeout=10).stdout.strip() or None
        except (OSError, subprocess.SubprocessError): pass
    c = cfg()
    return {"installed": INSTALLED.exists(), "tag": tag, "newest": st.get("newest"), "checked": st.get("checked"), "at": st.get("at"), "failed": st.get("failed") or [],
            "error": st.get("error") or st.get("stuck"), "running": running, "auto_update": c.get("auto_update", True), "update_every_s": c.get("update_every_s") or 300, "update_pace": c.get("update_pace") or "every",
            "app": st.get("app") if isinstance(st.get("app"), str) and re.fullmatch(r"\d{1,6}\.\d{1,6}\.\d{1,6}", st["app"]) else None}   # the desktop app's newest version (update.py app_version), for ui/oldapp.js


def update_do(what):
    """Check now waits for the answer. Update now runs outside this app, in the timer's own service: an update restarts this app."""
    if not INSTALLED.exists(): raise ValueError("this Hive wasn't installed from a release, so it has nothing to update")
    f = HOME / "core" / "update.py"
    if what == "check":
        try: r = subprocess.run([sys.executable, "-I", str(f), "--check"], env=child_env(), capture_output=True, text=True, timeout=120)
        except OSError as e: raise ValueError(f"couldn't look for a release: {e}")
        if r.returncode: raise ValueError(short(r.stderr, 300))
    elif what == "install":
        now = STATE / "update-now"
        now.write_text("")
        try: done = subprocess.run(["systemctl", "--user", "start", "--no-block", "hive-update.service"], capture_output=True, timeout=30, env=child_env()).returncode == 0
        except (OSError, subprocess.SubprocessError): done = False
        if not done:
            now.unlink(missing_ok=True)
            try: subprocess.Popen([sys.executable, "-I", str(f)], env=child_env(), start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            except OSError as e: raise ValueError(f"couldn't start the update: {e}")
    else: raise ValueError("check or install")
    return update_view()


def send_feedback(d):
    """A consumer Hive's Send feedback: to the makers through the report module, which scrubs the comment and keeps a copy. Never onto this board."""
    f = HOME / "modules" / "report" / "report.py"
    if not SETTINGS.is_file() or not f.is_file(): raise ValueError("this Hive has no way to send feedback to the makers")
    text, page, image = d.get("text"), d.get("page"), d.get("image")
    if not isinstance(text, str) or len(text) > 8000: raise ValueError("a comment can be up to 8,000 characters")
    if image is not None and not (isinstance(image, str) and image.startswith("/9j/") and len(image) <= 450000): raise ValueError("the picture is too large to send")
    if not text.strip() and not image: raise ValueError("write a comment or add a picture first")
    try: r = subprocess.run([sys.executable, "-I", str(f), "feedback"], input=json.dumps({"text": text, "page": page, "image": image}), env=child_env(), capture_output=True, text=True, timeout=45)
    except OSError as e: raise ValueError(f"couldn't send it: {e}")
    if r.returncode: raise ValueError(short(r.stderr, 300).removeprefix("not sent: ") or "couldn't send it")
    return {"ok": True}



def issue_link(d):
    """A consumer Hive's "Open as a GitHub issue": a scrubbed, prefilled new-issue link on the project's repo, which the person
    reviews and posts from their own GitHub account. Nothing is sent from here and no token is used."""
    f = HOME / "modules" / "report" / "report.py"
    if not SETTINGS.is_file() or not f.is_file(): raise ValueError("this Hive has no repository to open issues on")
    text, page = d.get("text"), d.get("page")
    if not isinstance(text, str) or not text.strip() or len(text) > 8000: raise ValueError("write what went wrong first (up to 8,000 characters)")
    page = page if isinstance(page, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,40}", page) else "app"
    title = " ".join(text.split())[:80] or "Problem on the %s page" % page
    try: r = subprocess.run([sys.executable, "-I", str(f), "issue", title], input="%s\n\n(from the %s page)" % (text, page), env=child_env(), capture_output=True, text=True, timeout=20)
    except OSError as e: raise ValueError(f"couldn't make the link: {e}")
    m = re.search(r"https://github\.com/\S+/issues/new\?\S+", r.stdout)
    if not m: raise ValueError(short(r.stdout or r.stderr, 300) or "couldn't make the link")
    return {"ok": True, "url": m.group(0)}


def report_now():
    """Sharing was just turned on: send now instead of at the next 6-hour timer, so the makers and the person needn't wonder. Best effort; the timer is still there."""
    f = HOME / "modules" / "report" / "report.py"
    if not f.is_file(): return
    try: subprocess.Popen([sys.executable, "-I", str(f), "send"], env=child_env(), start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except OSError: pass


def share_copy():
    """Settings' Send a copy now: the same scrubbed bundle as `hive-report bundle --yes`, for someone who never opens a terminal. The report module refuses unless share.everything is on."""
    f = HOME / "modules" / "report" / "report.py"
    if not SETTINGS.is_file() or not f.is_file(): raise ValueError("this Hive has no way to send a copy to the makers")
    try: r = subprocess.run([sys.executable, "-I", str(f), "bundle", "--yes"], env=child_env(), capture_output=True, text=True, timeout=90)
    except (OSError, subprocess.SubprocessError) as e: raise ValueError(f"couldn't send it: {e}")
    said = r.stdout.strip()
    if r.returncode or not said.startswith("bundle sent"): raise ValueError(short(said or r.stderr, 300) or "couldn't send it")
    return {"ok": True}


def share_pack():
    """Settings' Send everything: `hive-report pack --yes`, one zip of the board, log, projects and post files. The report module refuses unless share.everything is on."""
    f = HOME / "modules" / "report" / "report.py"
    if not SETTINGS.is_file() or not f.is_file(): raise ValueError("this Hive has no way to send a copy to the makers")
    try: r = subprocess.run([sys.executable, "-I", str(f), "pack", "--yes"], env=child_env(), capture_output=True, text=True, timeout=900)
    except (OSError, subprocess.SubprocessError) as e: raise ValueError(f"couldn't send it: {e}")
    said = r.stdout.strip()
    if r.returncode or not said.startswith("everything sent"): raise ValueError(short(said or r.stderr, 300) or "couldn't send it")
    return {"ok": True, "said": said.removeprefix("everything sent: ")}


def module_repo(name):
    """The GitHub page of a module that is its own clone, or None. Built from owner/repo alone, so a token in the remote's URL can't reach the page."""
    d = HOME / "modules" / name
    if not (d / ".git").exists(): return None  # otherwise git would answer for ~, the repo around it
    r = subprocess.run(["git", "-C", str(d), "config", "--get", "remote.origin.url"], capture_output=True, text=True, timeout=10)
    m = re.fullmatch(r"(?:https://(?:[^@/]+@)?github\.com/|ssh://git@github\.com/|git@github\.com:)([\w.-]+/[\w.-]+?)(?:\.git)?/?", r.stdout.strip())
    return f"https://github.com/{m[1]}" if m else None


def module_where(name):
    """Where a module's code lives, for the page: "github" (repo holds the link), "git" (a remote elsewhere, never named here, since a URL can hold a token), or "local"."""
    d = HOME / "modules" / name
    if module_repo(name): return "github"
    if not (d / ".git").exists(): return "local"
    r = subprocess.run(["git", "-C", str(d), "config", "--get", "remote.origin.url"], capture_output=True, text=True, timeout=10)
    return "git" if r.stdout.strip() else "local"


def modules_view():
    """`hive module list --json`, with where each installed one's code lives: {name, state, source, about, needs, default, recommended, repo, where}."""
    r = subprocess.run([str(HIVE_BIN), "module", "list", "--json"], capture_output=True, text=True, env=child_env(), cwd=str(HOME), timeout=30)
    try: rows = json.loads(r.stdout)
    except ValueError: return []
    for m in rows:
        m["repo"] = module_repo(m["name"])
        m["where"] = module_where(m["name"]) if m["state"] == "installed" else None
        listed = [k for k in (m.get("skills") or []) if isinstance(k, dict) and k.get("name")]   # E203h: the catalog's word for one not cloned yet
        m["skills"] = module_skills(m["name"], m["state"]) or ([{"name": str(k["name"]), "about": str(k.get("about") or "")} for k in listed] if m["state"] != "installed" else [])
    return rows


def skill_about(f):
    """A SKILL.md's description: line (its frontmatter), cut to one sentence, or ""."""
    try: t = Path(f).read_text(errors="replace")[:4000]
    except OSError: return ""
    d = skill_front(t)[1]   # E203h: block (>, |) and quoted descriptions read as their words, not ">" or \"escapes\"
    if not d: return ""
    d = re.sub(r"\s+", " ", d).strip()
    d = re.sub(r"^Use (?:this )?(?:when|for|after|before)\s+", "", d)   # "Use when someone ..." reads as an instruction to the model; the page says what it is for
    d = d[:1].upper() + d[1:]
    return d if len(d) <= 160 else d[:159].rsplit(" ", 1)[0].rstrip(" -,;:") + "…"   # cut between words, not "or a on…"


def skills_dir():
    """The first login's skills folder, where hive module add links a module's skills (core/hive module_links)."""
    ls = (jload(HOME / "core" / "config.json", {}) or {}).get("logins") or ["~/.claude"]
    return Path(str(ls[0]).replace("~", str(HOME), 1)) / "skills"


def module_skills(name, state):
    """E203d: the skills a module brings, [{name, about}], from its module.json provides.skills: the installed copy, or for one not yet
    added, the copy that ships with this release (core/modules). A public module not yet cloned has no manifest here: modules_view then
    takes the skills its catalog entry lists (core/hive catalog_skills, E203h)."""
    for d in ([HOME / "modules" / name] if state == "installed" else [HOME / "core" / "modules" / name]):
        m = jload(d / "module.json", {}) or {}
        out = []
        for sp in (m.get("provides") or {}).get("skills") or []:
            q = Path(str(sp))
            if ".." in q.parts or not q.parent.name: continue
            out.append({"name": q.parent.name, "about": skill_about(d / q), **({"off": q.parent.name in skills_off()} if state == "installed" else {})})
        return out
    return []


# Settings > Connectors (projects/everyday/CONNECTORS.md, E55): read-only. The rows come from connectors.json; their state is read from
# the module list (is `reach` in), the secrets folder (names only) and `systemctl --user is-active`. Nothing here runs `conn`: turning a
# connector on stays an agent's or a terminal's step, and the only writes on that screen are the existing /api/module and /api/secret.
CONNECTORS = Path(__file__).resolve().parent / "connectors.json"


def connector_repo():
    """The reach bundle's GitHub page, from the module catalog (core/modules.json on an install, core/dist/modules.json on a source tree), or None."""
    for f in (HOME / "core" / "modules.json", HOME / "core" / "dist" / "modules.json"):
        m = re.fullmatch(r"(https://github\.com/[\w.-]+/[\w.-]+?)(?:\.git)?/?", str(((jload(f, {}) or {}).get("reach") or {}).get("repo") or ""))
        if m: return m[1]
    return None


_CONN_CACHE = {}   # {secrets cap (bool): (at, view)}; set_secret empties it, so a token saved from the Secrets section shows at once
UNIT_NAME = re.compile(r"[\w@.-]+")   # connectors.json's unit names go to systemctl as argv; a bad edit there is dropped, not run


def unit_file(u):
    """A table unit as systemctl wants it: arm-watch.timer stays, a bare conn@ntfy gets .service (bare in the table, so the export's address scan passes)."""
    return u if re.search(r"\.(service|timer|socket|path)$", u) else u + ".service"


def connector_states(rows, installed, folder, have, active, repo=None):
    """Each row's state: cant_load, restarting, token_missing, on, two_way, ready, usable, nothing or off. folder(name) is its code
    folder or None; have is the set of secret names present, or None for a caller without the secrets cap (then no state tells which
    secrets exist: no Ready, Set up or Token missing, and no saved flag); active maps a unit to its is-active word; repo is the
    bundle's GitHub page, for each row's README link.
    ready: it has a unit and its secret is saved, so an agent or a terminal can turn it on. usable: no unit, and its secret is saved, so
    the agent can use it now (a pasted calendar link). nothing: no unit and no secret, so there's nothing to turn on (an agent sets it up).
    off: anything else not running, including a unit with no secret (ntfy, web push, feeds), which still needs its own setup."""
    out = []
    for c in rows:
        r = {k: c.get(k) for k in ("name", "kind", "label", "line", "needs", "secret", "can_finish_here", "two_way", "link", "shared")}
        r["readme"] = f"{repo}/blob/main/{c['name']}/README.md" if repo else None
        if not installed: r["state"] = None
        else:
            unit, sec = c.get("unit") or "", c.get("secret")
            d, a = folder(c["name"]), active.get(unit, "")
            has = None if have is None or not sec else sec in have
            if have is not None and sec: r["saved"] = has
            if d is None or not (d / "module.json").is_file() or a == "failed": r["state"] = "cant_load"
            elif a in ("activating", "deactivating", "reloading"): r["state"] = "restarting"   # a crash loop sits in activating (auto-restart)
            elif a == "active": r["state"] = "token_missing" if has is False else "on"
            elif c.get("two_way"): r["state"] = "two_way"
            elif has: r["state"] = "ready" if unit else "usable"
            elif not unit and not sec: r["state"] = "nothing"
            else: r["state"] = "off"
        out.append(r)
    return out


def connectors_view(fresh=False, secrets=True):
    """{installed, removable (reach is a module here, not loose folders), rows}; cached 30 s like the module list's slow parts, unless fresh (asked right after a write on that screen).
    secrets: the caller has the secrets cap; without it the states say nothing about which secrets exist (E55 review 6)."""
    hit = _CONN_CACHE.get(bool(secrets))
    if not fresh and hit and time.time() - hit[0] < 30: return hit[1]
    rows = (jload(CONNECTORS, {}) or {}).get("connectors", [])
    try: mods = {m["name"]: m for m in modules_view()}
    except (OSError, subprocess.SubprocessError, KeyError, TypeError): mods = {}
    bundle, local = HOME / "modules" / "reach", HOME / "modules"
    removable = (mods.get("reach") or {}).get("state") == "installed"
    installed = removable or (local / "conn").is_dir()   # reach as a bundle, or its folders laid out one by one (this box)
    def folder(name):
        for d in (bundle / name, local / name):
            if d.is_dir(): return d
        return None
    have = {s["name"] for s in secrets_view()} if secrets else None
    units = [c["unit"] for c in rows if c.get("unit") and UNIT_NAME.fullmatch(c["unit"])]
    active = {}
    if installed and units:
        try:
            r = subprocess.run(["systemctl", "--user", "is-active", *map(unit_file, units)], capture_output=True, text=True, timeout=10)
            active = dict(zip(units, r.stdout.split()))
        except (OSError, subprocess.SubprocessError): pass
    view = {"installed": installed, "removable": removable, "rows": connector_states(rows, installed, folder, have, active, connector_repo())}
    _CONN_CACHE[bool(secrets)] = (time.time(), view)
    return view


def skills_off():
    """E203f: skills the person turned off in Settings > Modules, kept in ~/.hive/skills-off.json; core/hive module add skips them too."""
    v = jload(STATE / "skills-off.json", [])
    return set(v) if isinstance(v, list) else set()


def skill_switch(module, skill, on):
    """E203f: turn one skill of an installed module off (its link leaves every login's skills folder, the module stays) or back on."""
    module, skill = str(module or "").strip(), str(skill or "").strip()
    if not (re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", module or "") and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", skill or "")): raise ValueError("name a module and one of its skills")
    d = HOME / "modules" / module
    mine = {s["name"] for s in module_skills(module, "installed")} if d.is_dir() else set()
    if skill not in mine: raise ValueError(f"{module} doesn't bring a skill called {skill}")
    target = (d / "skills" / skill)
    for sp in (jload(d / "module.json", {}) or {}).get("provides", {}).get("skills") or []:
        if Path(str(sp)).parent.name == skill: target = (d / str(sp)).parent
    off = skills_off()
    ls = (jload(HOME / "core" / "config.json", {}) or {}).get("logins") or ["~/.claude"]
    for l in ls:
        link = Path(str(l).replace("~", str(HOME), 1)) / "skills" / skill
        if on:
            if link.is_symlink() or link.exists():
                if not link.resolve().is_relative_to(d.resolve()): continue   # someone else's skill of that name: left alone
                link.unlink()
            link.parent.mkdir(parents=True, exist_ok=True); link.symlink_to(target)
        elif link.is_symlink() and link.resolve().is_relative_to(d.resolve()): link.unlink()
    off = (off - {skill}) if on else (off | {skill})
    STATE.mkdir(parents=True, exist_ok=True)
    tmp = STATE / "skills-off.json.tmp"; tmp.write_text(json.dumps(sorted(off))); tmp.replace(STATE / "skills-off.json")
    return f"The {skill} skill is {'on' if on else 'off'}" + ("" if on else f"; the {module} module stays added")


MY_SKILLS = "my-skills"   # E203h: the person's own skills, written from Settings > Modules > New skill, live in this module of their own
SKILL_NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")   # the chat apps' rule for a skill's name: lowercase letters, digits and hyphens, at most 64
SKILL_MAX = 100_000


def _front_val(block, k):
    """One key's value from YAML frontmatter, as hand-written SKILL.md files put it: plain, 'single' or "double" quoted (escapes
    undone), or a folded/literal block (description: > or |, then indented lines), joined into one line. None if the key isn't there."""
    lines = block.split("\n")
    for i, l in enumerate(lines):
        x = re.match(rf"{k}:[ \t]*(.*)$", l)
        if not x: continue
        v = x[1].strip()
        if re.fullmatch(r"[>|][+-]?\d*", v):
            more = []
            for n in lines[i + 1:]:
                if n.strip() and not n[:1].isspace(): break
                more.append(n.strip())
            return " ".join(w for w in more if w).strip()
        if v[:1] == '"':
            try: return str(json.loads(v))
            except ValueError: return v.strip('"').strip()
        if v[:1] == "'" and v[-1:] == "'" and len(v) > 1: return v[1:-1].replace("''", "'").strip()
        return v
    return None


def skill_front(text):
    """(name, description) from a SKILL.md's frontmatter, or (None, None)."""
    m = re.match(r"---\r?\n(.*?)\r?\n---\s*(?:\n|$)", str(text).lstrip("\ufeff").replace("\r\n", "\n"), re.S)
    if not m: return None, None
    return _front_val(m[1], "name"), _front_val(m[1], "description")


def skill_taken(name):
    """Whether a skill of this name is already here: in a login's skills folder (on or another's) or brought by any installed module."""
    ls = (jload(HOME / "core" / "config.json", {}) or {}).get("logins") or ["~/.claude"]
    for l in ls:
        f = Path(str(l).replace("~", str(HOME), 1)) / "skills" / name
        if f.is_symlink() or f.exists(): return True
    for d in [*(HOME / "modules").glob("*/module.json"), *(HOME / "core" / "modules").glob("*/module.json")]:
        if any(Path(str(sp)).parent.name == name for sp in ((jload(d, {}) or {}).get("provides") or {}).get("skills") or []): return True
    # a public module's skill from the catalog (not cloned yet): adding that module later would find the name taken and skip its skill
    for c in (HOME / "core" / "dist" / "modules.json", HOME / "core" / "modules.json", STATE / "marketplace.json"):
        cat = jload(c, {}) or {}
        for e in (cat.values() if isinstance(cat, dict) else cat if isinstance(cat, list) else []):
            if isinstance(e, dict) and any(isinstance(k, dict) and k.get("name") == name for k in e.get("skills") or []): return True
    return False


def skill_new(name=None, about=None, steps=None, text=None):
    """E203h (GAPS row 16): write a new skill the way the chat apps let a person make one, from a short form (name, what it is for,
    the steps) or an uploaded SKILL.md, into ~/modules/my-skills/skills/NAME/SKILL.md; list it in that module's provides.skills and
    link it into every login's skills folder, so agents can use it from their next run. Never overwrites a skill already here."""
    if text is not None:
        text = str(text).replace("\r\n", "\n")
        if len(text.encode()) > SKILL_MAX: raise ValueError("that SKILL.md is over 100 KB; a skill is a page of steps, so cut it down")
        name, about = skill_front(text)
        if not name or not about: raise ValueError("that file isn't a skill: a skill file starts with its name and what it's for, between two --- lines")
    else: name = str(name or "").strip().lower()
    name = str(name or "").strip()
    about = re.sub(r"\s+", " ", str(about or "")).strip()
    if not SKILL_NAME.fullmatch(name): raise ValueError("a skill's name is one short word or words joined by hyphens, in small letters, like trip-planner")
    if not about: raise ValueError("say what the skill is for, so agents know when to use it")
    if len(about) > 1024: raise ValueError("keep what it's for under 1024 characters; the steps can hold the rest")
    if text is None:
        steps = str(steps or "").replace("\r\n", "\n").strip()
        if not steps: raise ValueError("write the steps the agent should follow")
        text = f"---\nname: {name}\ndescription: {json.dumps(about, ensure_ascii=False)}\n---\n\n# {name}\n\n{steps}\n"
        if len(text.encode()) > SKILL_MAX: raise ValueError("the steps are over 100 KB; a skill is a page of steps, so cut them down")
    if skill_taken(name): raise ValueError(f"there's already a skill called {name}; pick another name")
    d = HOME / "modules" / MY_SKILLS
    mf = d / "module.json"
    m = jload(mf, None) if mf.exists() else {"name": MY_SKILLS, "description": "The skills you added yourself. Each one is listed under Skills.", "provides": {"skills": []}}
    if not isinstance(m, dict): raise ValueError(f"modules/{MY_SKILLS}/module.json can't be read, so no skill was added")
    f = d / "skills" / name / "SKILL.md"
    if f.parent.exists() or f.parent.is_symlink(): raise ValueError(f"there's already a folder for {name} in modules/{MY_SKILLS}; pick another name")
    before = mf.read_text() if mf.exists() else None
    made = []
    try:
        (d / "skills").mkdir(parents=True, exist_ok=True)
        f.parent.mkdir(); f.write_text(text)
        sk = m.setdefault("provides", {}).setdefault("skills", [])
        if f"skills/{name}/SKILL.md" not in sk: sk.append(f"skills/{name}/SKILL.md")
        tmp = mf.with_name(".module.json.tmp"); tmp.write_text(json.dumps(m, indent=1) + "\n"); tmp.replace(mf)
        for l in (jload(HOME / "core" / "config.json", {}) or {}).get("logins") or ["~/.claude"]:
            link = Path(str(l).replace("~", str(HOME), 1)) / "skills" / name
            link.parent.mkdir(parents=True, exist_ok=True); link.symlink_to(f.parent); made.append(link)
    except OSError as e:   # half a skill helps nobody and blocks a retry ("already a skill"): take back what this call made
        for link in made: link.unlink(missing_ok=True)
        shutil.rmtree(f.parent, ignore_errors=True)
        if before is None: mf.unlink(missing_ok=True)
        else: mf.write_text(before)
        raise ValueError(f"the skill couldn't be saved ({e.strerror or e}), so nothing was added")
    if name in skills_off(): _write_off(skills_off() - {name})   # a name turned off once, long ago, for another module's skill
    return f"The {name} skill is added; agents can use it from their next run"


def skill_delete(name):
    """E203h: take away a skill the person wrote (only my-skills ones): its links, its folder and its line in the module's list."""
    name = str(name or "").strip()
    d = HOME / "modules" / MY_SKILLS
    if not SKILL_NAME.fullmatch(name) or name not in {s["name"] for s in module_skills(MY_SKILLS, "installed")}: raise ValueError(f"{name} isn't a skill you wrote here")
    for l in (jload(HOME / "core" / "config.json", {}) or {}).get("logins") or ["~/.claude"]:
        link = Path(str(l).replace("~", str(HOME), 1)) / "skills" / name
        if link.is_symlink() and link.resolve().is_relative_to(d.resolve()): link.unlink()
    shutil.rmtree(d / "skills" / name, ignore_errors=True)
    mf = d / "module.json"; m = jload(mf, {}) or {}
    m.setdefault("provides", {})["skills"] = [s for s in m["provides"].get("skills") or [] if Path(str(s)).parent.name != name]
    tmp = mf.with_name(".module.json.tmp"); tmp.write_text(json.dumps(m, indent=1) + "\n"); tmp.replace(mf)
    if name in skills_off(): _write_off(skills_off() - {name})
    return f"The {name} skill is deleted"


def _write_off(off):
    STATE.mkdir(parents=True, exist_ok=True)
    tmp = STATE / "skills-off.json.tmp"; tmp.write_text(json.dumps(sorted(off))); tmp.replace(STATE / "skills-off.json")


def module_do(what, name, skill=None, d=None):
    name = str(name or "").strip()
    if what == "skill-new": d = d or {}; return skill_new(d.get("skill_name"), d.get("about"), d.get("steps"), d.get("text") if isinstance(d.get("text"), str) else None)
    if what == "skill-delete": return skill_delete(skill)
    if what in ("skill-on", "skill-off"): return skill_switch(name, skill, what == "skill-on")
    if what not in ("add", "remove"): raise ValueError("add or remove")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*|(https://|ssh://|git@)[A-Za-z0-9_.@:/~+-]+", name): raise ValueError("give a module's name, or a git URL")
    if what == "remove" and name == "dash": raise ValueError("dash is this app, so it can't be removed from here")
    if what == "remove" and name == MY_SKILLS: raise ValueError("my-skills holds the skills you added; delete them one by one under Skills, so none goes by accident")
    r = subprocess.run([str(HIVE_BIN), "module", what, name], capture_output=True, text=True, env=child_env(), cwd=str(HOME), timeout=900)
    if r.returncode: raise ValueError(short(r.stderr or r.stdout, 500) or f"module {what} failed")
    return r.stdout[-2000:]


# The Slack door, set up from Settings > Modules > slack-door instead of by hand (modules/slack-door/README.md, Setup). The tokens go
# where the door reads them, mode 600, and are never sent back. Everyone in the chosen channel becomes an owner: the channel is the
# trust group, so a big one is refused. HIVE_SLACK_API points the calls at a stub for tests.
SLACK_API = os.environ.get("HIVE_SLACK_API", "https://slack.com/api/")
SLACK_MAX_PEOPLE = 20
SLACK_SAID = {"invalid_auth": "Slack refused the {what}: copy it again", "not_authed": "Slack refused the {what}: copy it again",
              "account_inactive": "the Slack app for the {what} was removed or its workspace closed", "token_revoked": "the {what} was revoked in Slack: make a new one",
              "missing_scope": "the Slack app lacks a permission: make it again from this page's manifest", "not_allowed_token_type": "that isn't the right kind of token for the {what}"}


def slack_dir(): return HOME / ".config/hive"


class SlackUnreachable(ValueError): pass


def slack_call(method, token, what, _timeout=20, **params):
    import urllib.request, urllib.error, urllib.parse
    req = urllib.request.Request(SLACK_API + method, data=urllib.parse.urlencode(params).encode(),
                                 headers={"Authorization": "Bearer " + token, "Content-Type": "application/x-www-form-urlencoded"})
    try:
        with urllib.request.urlopen(req, timeout=_timeout) as r: d = json.loads(r.read())
    except (urllib.error.URLError, OSError, ValueError) as e: raise SlackUnreachable(f"couldn't reach Slack ({short(str(e), 120)}): check this computer's connection")
    if not d.get("ok"):
        err = str(d.get("error") or "unknown")
        raise ValueError(SLACK_SAID.get(err, "Slack said {err} for the {what}").format(what=what, err=err))
    return d


_SLACK_TOKEN_SEEN = {}   # (bot token file's mtime_ns, size) -> (when checked, Slack's refusal in words or "")
_SLACK_CHECKING = {}     # the same key -> the thread asking Slack now
_SLACK_LOCK = threading.Lock()
SLACK_RECHECK, SLACK_WAIT = 300, 0.8


def _slack_token_check(key, token):
    try: slack_call("auth.test", token, "bot token (xoxb-)"); said = ""
    except SlackUnreachable: said = ""
    except (ValueError, OSError) as e: said = str(e)
    with _SLACK_LOCK:
        _SLACK_CHECKING.pop(key, None)
        if len(_SLACK_TOKEN_SEEN) > 8: _SLACK_TOKEN_SEEN.clear()   # old token files; a late answer for one must not wipe the current one
        _SLACK_TOKEN_SEEN[key] = (time.time(), said)


def slack_token_problem():
    """Slack's refusal of the stored bot token (revoked in Slack, app removed), or "": one auth.test at most every SLACK_RECHECK s per token file.
    The check runs in its own thread and the page waits at most SLACK_WAIT s for it, so a hung Slack never stalls Settings: the last known
    answer is shown and a later load gets the new one. A Slack that can't be reached says nothing, so a slow network never shows a working door as broken."""
    f = slack_dir() / "slack-door-bot-token"
    try: st = f.stat(); key = (st.st_mtime_ns, st.st_size)
    except OSError: return ""
    with _SLACK_LOCK:
        seen = _SLACK_TOKEN_SEEN.get(key)
        if seen and time.time() - seen[0] < SLACK_RECHECK: return seen[1]
        t = _SLACK_CHECKING.get(key)
        if not t:
            try: token = f.read_text().strip()
            except OSError: return ""
            t = _SLACK_CHECKING[key] = threading.Thread(target=_slack_token_check, args=(key, token), daemon=True); t.start()
    t.join(SLACK_WAIT)
    with _SLACK_LOCK: seen = _SLACK_TOKEN_SEEN.get(key)
    return seen[1] if seen else ""


def door_refusal_file(): return Path(os.environ.get("HIVE_DOOR_STATE") or HOME / ".local/state/slack-door") / "connect-refused.json"


def door_refusal():
    """What Slack said when the door last failed to connect (door.py note_connect), or None. Covers the app token, which the view's own check can't."""
    r = jload(door_refusal_file(), {}) or {}
    said = r.get("said") if isinstance(r, dict) else None
    return said if isinstance(said, str) and said.startswith("Slack refused") else None


def slack_door_view():
    c = jload(slack_dir() / "slack-door.json", {}) or {}
    toks = all((slack_dir() / f"slack-door-{k}-token").is_file() for k in ("bot", "app"))
    v = {"connected": bool(toks and isinstance(c, dict) and c.get("owners")), "channel": str(c.get("channel_name") or "") if isinstance(c, dict) else ""}
    if v["connected"] and (p := slack_token_problem() or door_refusal()): v["problem"] = p
    return v


def slack_door_connect(d, signer=None):
    bot, app, ch = (str(d.get(k) or "").strip() for k in ("bot_token", "app_token", "channel"))
    if not re.fullmatch(r"xoxb-[A-Za-z0-9-]{8,250}", bot) or not re.fullmatch(r"xapp-[A-Za-z0-9-]{8,250}", app): raise ValueError("The bot token starts xoxb- and the app token xapp-.")
    name = ch.lstrip("#").strip().lower()
    chan_ok = bool(re.fullmatch(r"[a-z0-9][a-z0-9_.-]{0,79}", name))
    if ch.startswith("#") and not chan_ok: raise ValueError("Give the channel's name, like #hive.")
    if len(ch) > 80: raise ValueError("That name is too long: give your name as Slack shows it, or a #channel.")
    me = slack_call("auth.test", bot, "bot token (xoxb-)")
    slack_call("apps.connections.open", app, "app token (xapp-)")
    if not ch.startswith("#"):   # empty, or a person's name: direct messages with the app (its Messages tab), no channel to make
        try: return slack_door_connect_dm(bot, app, ch, signer)
        except LookupError as e:   # a bare word that names nobody may be a channel written without its #
            if not chan_ok: raise ValueError(str(e))
    found, cursor = None, ""
    for _ in range(50):
        r = slack_call("conversations.list", bot, "bot token (xoxb-)", types="public_channel,private_channel", exclude_archived="true", limit="200", **({"cursor": cursor} if cursor else {}))
        found = next((c for c in r.get("channels") or [] if c.get("name") == name), None)
        cursor = (r.get("response_metadata") or {}).get("next_cursor") or ""
        if found or not cursor: break
    if not found: raise ValueError(f"The app can't see a channel #{name}. Check the name; a private channel needs /invite @Hive in it first.")
    if not found.get("is_member"): raise ValueError(f"The app isn't in #{name} yet. In Slack, type /invite @Hive there, then Connect again.")
    mem = [u for u in slack_call("conversations.members", bot, "bot token (xoxb-)", channel=found["id"], limit="200").get("members") or [] if u != me.get("user_id")]
    if len(mem) > SLACK_MAX_PEOPLE: raise ValueError(f"#{name} has {len(mem)} members. Everyone in the channel can direct this Hive with this computer's full rights, so pick one with {SLACK_MAX_PEOPLE} or fewer.")
    people = [u for u in mem if u != "USLACKBOT" and not (lambda x: x.get("is_bot") or x.get("deleted"))(slack_call("users.info", bot, "bot token (xoxb-)", user=u).get("user") or {})]
    if not people: raise ValueError(f"Nobody but the app is in #{name}. Join it yourself, then Connect again.")
    started = slack_door_save(bot, app, people, [found["id"]], "#" + name)
    dash_note(f"The Slack door was connected to #{name} by {signer or 'this machine'}, in the web app; {len(people)} owner(s). Tokens are in `~/.config/hive/slack-door-*-token`, mode 600. Don't print them.", "slack-door")
    return {"said": f"Connected to #{name}. {len(people)} {'person' if len(people) == 1 else 'people'} there can use it{started}.", **slack_door_view()}


def slack_door_connect_dm(bot, app, who, signer=None):
    """Connect with no channel: the owner talks to the app in its Messages tab. Who that is comes from the workspace's people: the only
    person in it, or the one whose Slack name matches what was typed. Nobody else is let in (the door answers listed people only)."""
    people, cursor = [], ""
    for _ in range(50):
        r = slack_call("users.list", bot, "bot token (xoxb-)", limit="200", **({"cursor": cursor} if cursor else {}))
        people += [u for u in r.get("members") or [] if u.get("id") != "USLACKBOT" and not u.get("is_bot") and not u.get("deleted") and not u.get("is_app_user")]
        cursor = (r.get("response_metadata") or {}).get("next_cursor") or ""
        if not cursor: break
    key = lambda x: re.sub(r"\s+", " ", str(x or "")).strip().lstrip("@").lower()
    if who.strip():
        want = key(who)
        hit = [u for u in people if want in {key(u.get("name")), key(u.get("real_name")), key((u.get("profile") or {}).get("display_name")), key((u.get("profile") or {}).get("real_name"))} - {""}]
        if not hit: raise LookupError(f"Nobody in this Slack is called {who.strip()}. Give your name as Slack shows it, or a #channel.")
        if len(hit) > 1: raise ValueError(f"{len(hit)} people in this Slack are called {who.strip()}. Use a #channel with just you in it instead.")
    else:
        if not people: raise ValueError("The app can't see anyone in this Slack. Check that the app has the users:read scope (step 1's link adds it).")
        if len(people) > 1: raise ValueError(f"This Slack has {len(people)} people. Type your name as Slack shows it in the box, or a #channel, so only you can use the Hive.")
        hit = people
    owner = hit[0]["id"]
    started = slack_door_save(bot, app, [owner], [], "direct messages")
    dash_note(f"The Slack door was connected to direct messages with the app by {signer or 'this machine'}, in the web app; one owner. Tokens are in `~/.config/hive/slack-door-*-token`, mode 600. Don't print them.", "slack-door")
    return {"said": f"Connected to your direct messages with the app. Open the app in Slack and write to it there{started}.", **slack_door_view()}


def slack_door_save(bot, app, owners, channels, label):
    """Install and start the door with these tokens, owners and channels (an empty list: direct messages only). Returns a note for a test Hive."""
    door = HOME / "modules" / "slack-door" / "door.py"
    if not door.is_file(): module_do("add", "slack-door")
    r = subprocess.run([sys.executable, "-I", str(door), "install"], capture_output=True, text=True, env=child_env(), cwd=str(HOME), timeout=60)
    if r.returncode: raise ValueError(short(r.stderr or r.stdout, 300) or "slack-door install failed")
    sd = slack_dir(); sd.mkdir(parents=True, exist_ok=True)
    write_text_private(sd / "slack-door-bot-token", bot + "\n")
    write_text_private(sd / "slack-door-app-token", app + "\n")
    door_refusal_file().unlink(missing_ok=True)   # Slack just took both tokens: an old refusal no longer holds
    c = jload(sd / "slack-door.json", {}) or {}
    c = c if isinstance(c, dict) else {}
    c.update(owners=owners, members=[u for u in c.get("members") or [] if u not in owners], channels=channels, channel_name=label)
    write_text_private(sd / "slack-door.json", json.dumps(c, indent=1) + "\n")
    # Start it only when systemd's units are this Hive's: a test Hive under another HOME must not restart the machine's real door.
    if HOME.resolve() == Path(pwd.getpwuid(os.getuid()).pw_dir).resolve():
        for a in (["daemon-reload"], ["enable", "--now", "slack-door.path"], ["restart", "slack-door.service"]):
            q = subprocess.run(["systemctl", "--user", *a], capture_output=True, text=True, timeout=60, env=child_env())
            if q.returncode: raise ValueError(f"saved, but the door didn't start: {short(q.stderr, 200)}")
        started = ""
    else: started = " (a test Hive: the door's service wasn't started)"
    return started


def slack_door_disconnect(signer=None):
    """Settings > Modules > slack-door "Disconnect": stop the door, then delete both token files so nothing can answer in Slack. slack-door.json
    stays (owners, channel), so Connect again keeps who's on the list. Like Connect, only the real home's systemd units are touched."""
    stopped = " (a test Hive: no service to stop)"
    if HOME.resolve() == Path(pwd.getpwuid(os.getuid()).pw_dir).resolve():
        for a in (["disable", "--now", "slack-door.path"], ["stop", "slack-door.service"]):
            q = subprocess.run(["systemctl", "--user", *a], capture_output=True, text=True, timeout=60, env=child_env())
            if q.returncode and "not loaded" not in q.stderr and "does not exist" not in q.stderr: raise ValueError(f"the door didn't stop, so the tokens are kept: {short(q.stderr, 200)}")
        stopped = ""
    for k in ("bot", "app"): (slack_dir() / f"slack-door-{k}-token").unlink(missing_ok=True)
    dash_note(f"The Slack door was disconnected by {signer or 'this machine'}, in the web app: its tokens are deleted and it answers nobody in Slack.", "slack-door")
    return {"said": f"Disconnected. Nothing answers in Slack now{stopped}.", **slack_door_view()}

def shoplock():
    """Core's shoplock.py (goal-to-board G10m), or None on a core from before it: who may allow a script outside the sandbox once a factory sign-in is
    kept here, and the lock that keeps the two apart."""
    if str(HOME / "core") not in sys.path: sys.path.insert(0, str(HOME / "core"))
    try: import shoplock as m
    except ImportError: return None
    return m if m.HOME == HOME else None   # core only knows its own home


def agentlogin():
    """Core's agentlogin.py (goal-to-board G10q2): agents off the owner's own Claude folder, and what they left there put aside. None on a core from before it."""
    if str(HOME / "core") not in sys.path: sys.path.insert(0, str(HOME / "core"))
    try: import agentlogin as m
    except ImportError: return None
    return m if m.HOME == HOME and hasattr(m, "clear") else None   # core only knows its own home


def own_login(look=False):
    """What the owner still has to do in the app before a factory sign-in opens: "move" (agents get a Claude login folder of their own), "wait" (one may still run
    on the owner's), "clear" (see what agents left there, and put it aside), or "" when that isn't what stands in the way. look: with what is in the folder.
    An address in it is masked: the owner's email never goes to the page."""
    m, al = shoplock(), agentlogin()
    if not m or not al or m.makers(): return {"step": ""}
    for _ in range(2):   # the wait can end between the two answers
        no = al.why()
        if no and m.may_sign_in() == no: break
    else: return {"step": ""}
    kept = al.tilde(al.KEPT)
    try: on_plain = any(al.plain(l) for l in al.logins(al.config()))
    except (OSError, ValueError): return {"step": "wait", "why": "The list of Claude logins (core/config.json) can't be read.", "kept": kept}
    if on_plain or not al.moved(): return {"step": "move", "kept": kept}
    if al.waits(): return {"step": "wait", "why": "An agent that started before the move may still be running in your folder.", "kept": kept}
    if not look: return {"step": "clear", "kept": kept}
    try: found = al.look()
    except al.Failed as e: return {"step": "clear", "why": f"{e}."[:1].upper() + f"{e}."[1:], "folders": [], "kept": kept}
    hide = lambda t: re.sub(r"[^\s@,;:\"'<>()]+@[\w-]+(?:\.[\w-]+)+", "(an email address)", t)
    return {"step": "clear", "kept": kept, "folders": [{"path": f["path"], "entries": [{**e, "name": hide(e["name"]), "says": [hide(x) for x in e["says"]]} for e in f["entries"]]} for f in found]}


def own_login_do(d):
    """The owner's press: start the agents' own sign-in, or put aside what they left. Only on a plain yes; nothing is deleted."""
    step = own_login()["step"]
    if d.get("do") == "move":
        if step != "move": raise ValueError("agents have a Claude login folder of their own already")
        return SIGNIN.start_own()
    if d.get("do") != "clear" or d.get("yes") is not True: raise ValueError("do: move, or clear with your yes")
    if step != "clear": raise ValueError("there is nothing to put aside now")
    al = agentlogin()
    try: done = al.clear()
    except al.Failed as e: raise ValueError(f"Nothing was put aside: {e}." if al.moved().get("clearing") is None else f"Not finished: {e}.")
    return {**own_login(), "cleared": [[al.tilde(a), al.tilde(b)] for a, b in done]}


def login_box():
    """Core's sandbox module when this Hive's agents are boxed, else None. They can write in the login folders, and Claude Code acts on what some
    files there say, so nothing here starts it on one: it signs in and runs on a clean folder instead (core/sandbox.py signing_in, outside)."""
    if not may_be_boxed(): return None
    if str(HOME / "core") not in sys.path: sys.path.insert(0, str(HOME / "core"))
    try: import sandbox
    except ImportError: return None
    return sandbox if hasattr(sandbox, "signing_in") and sandbox.HOME == HOME and sandbox.on() else None   # an older core hasn't the calls; core only knows its own home


class SignIn:
    """`claude auth login` needs a terminal, so this gives it one: a pty the page reads the link from and types the code into. One at a
    time. It holds no token: Claude Code writes its own credentials into the login's directory. With the sandbox on it writes them into a
    clean folder, and core moves the sign-in from there into the login when it ends (login_box). A sign-in for a year is core's own
    command in the same pty (watch_year)."""
    ON = ("starting", "waiting", "checking")
    YEAR_TOKEN = re.compile(r"sk-ant-oat\d\d-[\w-]{20,400}", re.A)   # as in core/hive

    def __init__(self):
        self.lock = threading.Lock()
        self.proc, self.fd, self.st = None, None, {"state": "idle"}
        self.sent = False   # a code went to the one-year sign-in and it hasn't answered yet

    def view(self):
        with self.lock: return dict(self.st)

    @staticmethod
    def plain(raw):
        return re.sub(r"\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b\[[0-9;?]*[ -/]*[@-~]", "", raw.decode(errors="replace"))

    def start(self, name=None, console=False, year=False):
        name = (name or "").strip() or None
        if name and not re.fullmatch(r"[a-z0-9][a-z0-9-]*", name): raise ValueError("a login's name is lowercase letters, digits and dashes")
        ls = {l["name"]: l["path"] for l in logins()}
        if not name: name = next(iter(ls), None)
        path, new = ls.get(name), False
        if not path:
            if not name: raise ValueError("no login is configured in core/config.json")
            path, new = str(HOME / f".claude-{name}"), True
        if year and (new or login_changed(path) or not year_ok(path)): raise ValueError("a sign-in for a year is only for an account that was signed in here on a Pro or Max plan")
        with self.lock:
            if self.proc and self.proc.poll() is None or self.st["state"] in self.ON: raise ValueError("a sign-in is already under way")
            if year: return self.start_year(name, path)
            self.st = {"state": "starting", "name": name, "new": new, "command": f"hive login {'add' if new else 'signin'} {name}" if (box := login_box()) else f"CLAUDE_CONFIG_DIR={path} claude auth login", "out": ""}
            if not (box and new): Path(path).mkdir(mode=0o700, exist_ok=True)
            clean = contextlib.ExitStack()
            try: folder = clean.enter_context(box.signing_in(path)) if box else path
            except OSError as e:
                self.st = {**self.st, "state": "failed", "why": f"couldn't make a folder to sign in with ({type(e).__name__})"}
                return self.st
            master, slave = pty.openpty(); stamp = self.stamp(path)
            fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 50, 2000, 0, 0))  # wide, so the link isn't wrapped
            try:
                self.proc = subprocess.Popen(["claude", "auth", "login", "--console" if console else "--claudeai"], stdin=slave, stdout=slave, stderr=slave,
                                             env={**{k: v for k, v in child_env().items() if k != "ANTHROPIC_API_KEY"}, "CLAUDE_CONFIG_DIR": folder, "BROWSER": "true", "TERM": "xterm"},
                                             cwd=str(HOME), start_new_session=True, close_fds=True)
            except OSError as e:
                os.close(master); os.close(slave); self.leave(clean, False)
                self.st = {**self.st, "state": "failed", "why": f"couldn't run claude ({type(e).__name__})"}
                return self.st
            os.close(slave); self.fd = master
        threading.Thread(target=self.follow, args=(self.watch, self.proc, master, name, path, new, clean, stamp), daemon=True).start()
        return self.view()

    def follow(self, watch, proc, *a):
        """A watcher that breaks must not leave a sign-in under way for ever: no other could start."""
        try: watch(proc, *a)
        finally:
            if proc.poll() is None: proc.terminate()
            with self.lock:
                if self.proc is proc and self.st["state"] in self.ON: self.st.update(state="failed", why="The sign-in stopped before it finished. Try again.")

    @staticmethod
    def stamp(path):
        try: return (Path(path).expanduser() / ".credentials.json").stat().st_mtime_ns
        except OSError: return None

    def start_year(self, name, path):
        """With the lock held. No clean folder here: core's command makes its own, and refuses, tries and saves as it does in a terminal."""
        self.st, self.sent = {"state": "starting", "name": name, "new": False, "year": True, "refused": 0, "command": f"hive login signin {name} --year", "out": ""}, False
        master, slave = pty.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 50, 2000, 0, 0))   # wide: neither the link nor the token is wrapped
        try:
            self.proc = subprocess.Popen([str(HIVE_BIN), "login", "signin", name, "--year"], stdin=slave, stdout=slave, stderr=slave,
                                         env={**child_env(), "BROWSER": "true", "TERM": "xterm"}, cwd=str(HOME), start_new_session=True, close_fds=True)
        except OSError as e:
            os.close(master); self.st.update(state="failed", why=f"couldn't run hive ({type(e).__name__})")
            return dict(self.st)
        finally: os.close(slave)
        self.fd = master
        threading.Thread(target=self.follow, args=(self.watch_year, self.proc, master, path, self.stamp(path)), daemon=True).start()
        return dict(self.st)

    def start_own(self):
        """`hive login own` in the pty: a Claude login folder of their own for the agents. Core signs in, tries it and moves them, or changes nothing."""
        with self.lock:
            if self.proc and self.proc.poll() is None or self.st["state"] in self.ON: raise ValueError("a sign-in is already under way")
            self.st, self.sent = {"state": "starting", "own": True, "refused": 0, "command": "hive login own", "out": ""}, False
            master, slave = pty.openpty()
            fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 50, 2000, 0, 0))   # wide, so the link isn't wrapped
            try:
                self.proc = subprocess.Popen([str(HIVE_BIN), "login", "own"], stdin=slave, stdout=slave, stderr=slave,
                                             env={**child_env(), "BROWSER": "true", "TERM": "xterm"}, cwd=str(HOME), start_new_session=True, close_fds=True)
            except OSError as e:
                os.close(master); self.st.update(state="failed", why=f"couldn't run hive ({type(e).__name__})")
                return dict(self.st)
            finally: os.close(slave)
            self.fd = master
            threading.Thread(target=self.follow, args=(self.watch_own, self.proc, master), daemon=True).start()
            return dict(self.st)

    def watch_own(self, proc, fd):
        """What that terminal shows can name the owner's email, so none of it goes to the page: only the link, and sentences written here."""
        seen, since, end = b"", 0, time.time() + 900
        while time.time() < end:
            if select.select([fd], [], [], 0.5)[0]:
                try: b = os.read(fd, 65536)
                except OSError: b = b""
                if not b: break
                seen += b
            elif proc.poll() is not None: break
            else: continue
            url = re.search(r"https://[^\s\x07\x1b]+(?=[\s\x07\x1b])", seen.decode(errors="replace"))
            with self.lock:
                if self.proc is not proc or self.st["state"] == "cancelled": continue
                if url and self.st["state"] == "starting": self.st.update(url=url[0], state="waiting")
                if not self.sent: since = len(seen)
                elif len(re.findall(r"Paste ?code ?here", self.plain(seen))) > self.st["refused"] + 1 or (
                        (new := self.plain(seen[since:])) and "test run on" not in new and "Couldn't log in" not in new and re.search(r"(?i)invalid|error|expired", new)):   # it asks again, whatever words it says no in
                    self.sent, since = False, len(seen); self.st.update(state="waiting", refused=self.st["refused"] + 1)
        try: proc.wait(10 if time.time() < end else 0)
        except subprocess.TimeoutExpired:
            proc.terminate()   # core stops what it started and removes its folder, or finishes the move it's in
            try: proc.wait(5)
            except subprocess.TimeoutExpired: proc.kill(); proc.wait()
        out = self.plain(seen)
        if proc.returncode == 0: res = {"state": "done", "said": "Your agents have a Claude login folder of their own now. One that's working finishes in the old folder."}
        else:
            res = {"state": "failed", "why": "That account is already one of this Hive's Claude logins, so nothing changed. To use another one, start again and sign in with that one." if "is already login" in out
                   else "Claude signed in, but a test run on it failed, so nothing changed. Try again in a few minutes." if "test run on" in out
                   else "The sign-in worked, but your agents couldn't be moved to it, so nothing changed for them. Try again." if "Nothing changed for your agents" in out
                   else "Claude didn't take that code, so nothing changed. Start again to get a new one." if "code wasn't accepted" in out
                   else "The sign-in ran out of time, so nothing changed. Try again." if time.time() >= end
                   else "The sign-in didn't finish, so nothing changed. Try again."}
        try: os.close(fd)
        except OSError: pass
        SETUP.t = 0
        with self.lock:
            if self.proc is not proc: return
            self.fd = None
            if self.st["state"] == "cancelled" and res["state"] == "failed": return
            self.st.update(res); self.st.pop("url", None)
        sync_accounts()

    def watch_year(self, proc, fd, path, stamp):
        """Core runs `claude setup-token`, which prints a token that works for a year, then asks for that token, tries it and saves it. This
        hands the token from the one to the other, so the person only pastes the code. The token is on this terminal, so nothing the
        terminal shows goes to the page or a log: only the link, and sentences written here."""
        seen, typed, lost, end = b"", False, False, time.time() + 900
        while time.time() < end:
            if select.select([fd], [], [], 0.5)[0]:
                try: b = os.read(fd, 65536)
                except OSError: b = b""
                if not b: break
                seen += b
            elif proc.poll() is not None: break
            else: continue
            text = self.plain(seen); flat = re.sub(r"\s", "", text)   # Claude Code moves the cursor where a space would be
            if typed: continue
            url = re.search(r"https://[^\s\x07\x1b]+(?=[\s\x07\x1b])", seen.decode(errors="replace"))
            with self.lock:
                if self.proc is not proc or self.st["state"] == "cancelled": continue
                if self.sent and "PressEntertoretry" in flat:   # it asks again, with the same link
                    self.sent, seen = False, b""; self.st.update(state="starting", refused=self.st["refused"] + 1); os.write(fd, b"\r"); continue
                if url and self.st["state"] == "starting" and "Pastecodehere" in flat: self.st.update(url=url[0], state="waiting")
            if "Pastethetokenhere" not in flat: continue
            tok = self.YEAR_TOKEN.search(text)
            if not tok: lost = True; break
            with self.lock:
                if self.proc is proc and self.st["state"] != "cancelled": self.st["state"] = "checking"
            wait = time.time() + 5   # the prompt shows just before it stops echoing and drops what was typed until then
            while termios.tcgetattr(fd)[3] & termios.ECHO and time.time() < wait: time.sleep(0.05)
            if termios.tcgetattr(fd)[3] & termios.ECHO: lost = True; break
            time.sleep(0.3); os.write(fd, tok[0].encode() + b"\r"); typed, seen, tok = True, b"", None
        if lost: proc.terminate()
        try: proc.wait(10 if time.time() < end else 0)
        except subprocess.TimeoutExpired:
            proc.terminate()   # core stops what it started and removes its folders
            try: proc.wait(5)
            except subprocess.TimeoutExpired: proc.kill(); proc.wait()
        out = "" if lost else self.plain(seen)
        if proc.returncode == 0 or self.stamp(path) != stamp and login_ok(path):   # the second: stopped just after core saved it
            day = re.search(r"signed in until (\w+ \d+, \d{4})", out)
            res = {"state": "done", "said": (f"The sign-in lasts until {day[1]}. " if day else "") + "The Hive may not see how much of this account is used, and then its stop line can't hold runs back."}
        else:
            res = {"state": "failed", "why": "Claude made the sign-in, but a test run on it failed, so nothing changed. Try again in a few minutes." if "didn't accept that token" in out
                   else "Claude made the sign-in, but the test run on it didn't end in 3 minutes, so nothing changed. Try again later." if "didn't end in 3 minutes" in out
                   else "Claude made the sign-in, but the Hive couldn't read it, so nothing changed." if lost
                   else "This account isn't on a Pro or Max plan of your own, so use the usual Sign in." if "usual way" in out
                   else "The sign-in ran out of time, so nothing changed. Try again." if time.time() >= end
                   else "The sign-in didn't finish, so nothing changed. Try again."}
        try: os.close(fd)
        except OSError: pass
        SETUP.t = 0
        with self.lock:
            if self.proc is not proc: return
            self.fd = None
            if self.st["state"] == "cancelled" and res["state"] == "failed": return
            self.st.update(res); self.st.pop("url", None)
        sync_accounts()

    @staticmethod
    def leave(clean, take):
        """Out of the clean folder, which goes. take: move the sign-in made there into the login. Without it the login stays as it was."""
        class Drop(Exception): pass
        try:
            with clean:
                if not take: raise Drop
        except Drop: pass
        except Exception as e:   # said, never raised: the page would wait on "checking" for ever
            print(f"dash: the sign-in couldn't be moved into its login: {type(e).__name__}: {e}", file=sys.stderr); return f"The sign-in worked, but it couldn't be saved ({type(e).__name__})."
        return ""

    def watch(self, proc, fd, name, path, new, clean, stamp):
        raw, end = b"", time.time() + 900
        while time.time() < end:
            r, _, _ = select.select([fd], [], [], 1)
            if r:
                try: b = os.read(fd, 4096)
                except OSError: b = b""
                if not b: break
                raw += b
                url = re.search(r"https://[^\s\x07\x1b]+", raw.decode(errors="replace"))
                plain = self.plain(raw)
                with self.lock:
                    if self.proc is not proc: continue   # cancelled, and another has begun
                    if url: self.st.update(url=url[0], state="waiting")
                    self.st["out"] = plain[-600:]
            elif proc.poll() is not None: break
        try: proc.wait(10 if time.time() < end else 0)  # its terminal closed because it's finishing: let it write its credentials
        except subprocess.TimeoutExpired:
            proc.terminate()
            try: proc.wait(5)
            except subprocess.TimeoutExpired: proc.kill(); proc.wait()
        try: os.close(fd)
        except OSError: pass
        with self.lock:
            mine = self.proc is proc
            if mine: self.fd = None
            off = not mine or self.st.get("state") == "cancelled"
            if not off: self.st["state"] = "checking"
        lost = self.leave(clean, not off and proc.returncode == 0)
        if off: return
        SETUP.t = 0
        ok = login_ok(path) and not lost and (proc.returncode == 0 or not login_box() and self.stamp(path) != stamp)   # a sign-in that failed left the old one as it was, and that one may still work
        res = {"state": "done" if ok else "failed"}
        if lost: res["why"] = lost
        elif not ok: res["why"] = "Claude Code didn't report a sign-in. Try again, or run the command below in a terminal as this account."
        elif new:
            r = subprocess.run([str(HIVE_BIN), "login", "add", name], capture_output=True, text=True, env=child_env(), cwd=str(HOME), stdin=subprocess.DEVNULL, timeout=300)
            if r.returncode: res = {"state": "failed", "why": short(r.stderr or r.stdout, 500)}
            else: res["said"] = short(r.stdout, 500)
        with self.lock: self.st.update(res); self.st.pop("url", None)
        SETUP.t = 0
        sync_accounts()

    def code(self, code):
        code = str(code or "").strip()
        if not code or len(code) > 4096 or "\n" in code: raise ValueError("paste the code from the sign-in page")
        with self.lock:
            year = self.st.get("year") or self.st.get("own")   # both: one code at a time, and what the terminal shows stays here
            if self.fd is None or not self.proc or self.proc.poll() is not None or (year and (self.sent or self.st["state"] != "waiting")): raise ValueError("no sign-in is waiting for a code")
            if year and re.search(r"[^!-~]", code): raise ValueError("that isn't the code from the sign-in page")   # a control key in it would act on the terminal
            self.sent = bool(year)
            if self.st.get("own"): self.st["state"] = "checking"
            os.write(self.fd, code.encode() + b"\r")

    def cancel(self):
        with self.lock:
            if self.proc and self.proc.poll() is None:
                if self.st["state"] != "cancelled": self.st["state"] = "cancelled"; self.proc.terminate()   # once: a second signal would cut its cleaning up short
            elif self.st["state"] not in self.ON: self.st = {"state": "idle"}


SIGNIN = SignIn()


class DesignRoom:
    """Claude Design from the Design page: a real interactive Claude Code on a login, because /design needs one (artifacts are off under -p and for
    agents). The person starts it and types into it. It runs in tmux in its own unit, so it outlives a dash restart and has its own memory ceiling
    (the dash's is 300M). One at a time, fixed command, a short list of keys, gone after 6 hours. No agent drives it: see kb/claude-design-access.md."""
    SOCK, CONF, DIR, UNIT = HOME / ".hive" / "design.tmux", HOME / ".hive" / "design.tmux.conf", HOME / "designs", "hive-design"
    KEYS = {"enter": "Enter", "esc": "Escape", "up": "Up", "down": "Down", "tab": "Tab", "stop": "C-c"}
    LINK = re.compile(r"https://claude\.ai/(?:code/)?artifact/[\w-]+")
    # Claude Code's own words on the screen. Standalone Claude Design, and with it this sign-in and grant, closes by this date (its message, 2026-11-03).
    NEEDS_SIGNIN, SIGNED_IN, GRANTED, REVOKED = "run /design-login", "Design-system access authorized", "Design agent access granted", "Design agent access revoked"
    CONNECT_UNTIL = "2026-12-14"
    # With the sandbox on: Claude Code on a clean folder with the login's sign-in alone, and none of the settings agents can leave in ~/designs. The folder is
    # new each time, so it's told the person trusts ~/designs, which it would ask at every start. Ctrl-C is a key on the page, for Claude Code only.
    CLEAN = """import json, os, signal, subprocess, sys
core, login, here = sys.argv[1:]
sys.path.insert(0, core)
import sandbox
for s in (signal.SIGTERM, signal.SIGHUP): signal.signal(s, lambda *a: sys.exit(1))
signal.signal(signal.SIGINT, lambda *a: None)
with sandbox.outside(login) as d:
    if d == login: sys.exit("the sandbox was turned off just now: start it again")
    f = os.path.join(d, ".claude.json"); j = json.load(open(f)); j["projects"] = {here: {"hasTrustDialogAccepted": True}}
    with open(f, "w") as o: json.dump(j, o)
    sys.exit(subprocess.call(["claude", "--strict-mcp-config", "--setting-sources", "user"], env={**os.environ, "CLAUDE_CONFIG_DIR": d}))
"""
    # The sign-in page Claude Code gives, on Anthropic's hosts only, because anything can print a link on that screen. No sample of it has survived, so this is forgiving.
    SIGNIN_LINK = re.compile(r"https://(?:[\w-]+\.)*(?:claude\.ai|claude\.com|anthropic\.com)/[^\s\"'<>]*")
    STEP_KEEP_S = 120  # how long "approved" or "that failed" stays on the page

    def __init__(self):
        self.lock = threading.Lock()
        self.connecting = threading.Lock()
        self.who = None
        self.step = None

    def set_step(self, login, phase, why=""):
        self.step = {"login": login, "phase": phase, "why": why, "at": time.time()}

    @classmethod
    def signin_link(cls, screen):
        """The sign-in link the last /design-login put on the screen, or None. Claude Code can break a long link across lines, so a full line runs on into the next."""
        at = max(screen.rfind("\u276f /design-login"), screen.rfind("> /design-login"))
        if at < 0: at = screen.rfind("/design-login")
        if at < 0: return None
        lines, url = screen[at:].split("\n"), None
        for i, line in enumerate(lines[1:], 1):
            m = cls.SIGNIN_LINK.search(line)
            if not m: continue
            url = m.group(0)
            if re.match(r"https://[^/]+/(?:code/)?artifact/", url): url = None; continue  # a design link on the screen is not a sign-in page
            for more in lines[i + 1:]:
                if len(line.rstrip()) < 90 or not re.fullmatch(r"\s*[\w\-.~:/?#\[\]@!$&()*+,;=%]+\s*", more): break
                url += more.strip(); line = more
        return url

    @staticmethod
    def design_on(plan):
        """Can this plan use Claude Design? Anthropic's admin guide, read 2026-11-03: Free, Pro, Max, Ultra, Team and Enterprise, and on the last two an admin can turn it off."""
        word = (plan or "").split(" ")[0]
        if word in ("Free", "Pro", "Max", "Ultra"): return "yes"
        if word in ("Team", "Enterprise"): return "admin"
        return "unknown"

    def accounts(self, connected, links):
        """Every login, including those it can't start on now, and why not. Never the path: this goes to the page."""
        used = {l.get("login") for l in links} | set(connected)
        open_now, told = {l["name"] for l in self.open_logins()}, self.told()
        why = lambda l: "paused" if l.get("paused") else "signed out" if self.signed_out(l["path"], told) else "used up for this week"
        out = []
        for l in logins():
            line = (l.get("stop") or {}).get("weekly") or (l.get("stop") or {}).get("global") or 100
            out.append({"name": l["name"], "plan": l.get("plan"), "design": self.design_on(l.get("plan")), "used_here": l["name"] in used, "connected": l["name"] in connected,
                        "weekly": l.get("weekly"), "stop": line, "open": l["name"] in open_now, "closed_why": "" if l["name"] in open_now else why(l)})
        return out

    def tmux(self, *args, stdin=None):
        return subprocess.run(["tmux", "-u", "-S", str(self.SOCK), "-f", str(self.CONF), *args], input=stdin, capture_output=True, text=True, errors="replace", timeout=10)

    @staticmethod
    def told(): return (jload(STATE / "starter.json", {}) or {}).get("auth_told") or {}

    @staticmethod
    def signed_out(path, told):
        """Is this login signed out, by what is already on disk? Runs no `claude auth status`: the page asks for this list often."""
        if login_rejected(path, told): return True
        return bool((box := login_box()) and not box.status(path, own=not os.environ.get("CLAUDE_CODE_OAUTH_TOKEN")).get("loggedIn"))

    def open_logins(self):
        """The logins it may start on: the same stops as agents, so not one that's paused, signed out or used up for the week."""
        told = self.told()
        def room(l):
            line = (l.get("stop") or {}).get("weekly") or (l.get("stop") or {}).get("global") or 100
            return not l.get("paused") and (l.get("weekly") or 0) < line and not self.signed_out(l["path"], told)
        return [l for l in logins() if room(l)]

    def running(self):
        return self.SOCK.exists() and self.tmux("has-session", "-t", "design").returncode == 0

    def links(self, screen=""):
        """The designs seen so far, newest first, kept so they outlast the session."""
        path, have = self.DIR / "links.json", []
        try: have = json.loads(path.read_text())
        except (OSError, ValueError): pass
        new = [u for u in dict.fromkeys(self.LINK.findall(screen)) if u not in {x.get("url") for x in have}]
        if new:
            who = self.session_login()
            have = [{"url": u, "at": int(time.time()), **({"login": who} if who else {})} for u in reversed(new)] + have
            self.DIR.mkdir(exist_ok=True); path.write_text(json.dumps(have))
        return have

    def view(self):
        run, screen = self.running(), ""
        if run:
            screen = self.tmux("capture-pane", "-p", "-J", "-S", "-5000", "-t", "design").stdout.rstrip()[-200000:]
        links, connected = self.links(screen), self.connected(screen)
        step = self.step
        if step and (not run or (step["phase"] in ("done", "revoked", "failed") and time.time() - step["at"] > self.STEP_KEEP_S)): step = self.step = None
        if step and step["phase"] == "signin": step = {**step, "link": self.signin_link(screen)}
        return {"running": run, "screen": screen, "links": [l for l in links if not l.get("gone")], "accounts": self.accounts(connected, links), "dir": str(self.DIR), "step": step,
                "connected": connected, "session_login": self.session_login() if run else None, "can_connect": time.strftime("%Y-%m-%d") <= self.CONNECT_UNTIL, "connect_until": self.CONNECT_UNTIL, "agents_design": shutil.which("hive-design") is not None}

    def session_login(self):
        """The login the running session is on, from its unit's command line."""
        if self.who: return self.who
        r = subprocess.run(["systemctl", "--user", "show", self.UNIT + ".service", "-p", "ExecStart", "--value"], capture_output=True, text=True, timeout=10)
        self.who = next((l["name"] for l in logins() if f"CLAUDE_CONFIG_DIR={l['path']} " in r.stdout + " "), None)
        return self.who

    def connected(self, screen=""):
        """The logins whose Claude Design projects agents may use, as last seen on a session's screen, kept so they outlast it."""
        path, have = self.DIR / "connected.json", []
        try: have = json.loads(path.read_text())
        except (OSError, ValueError): pass
        got, gone = screen.rfind(self.GRANTED), screen.rfind(self.REVOKED)
        who = self.session_login() if got >= 0 or gone >= 0 else None
        if who and (got > gone) != (who in have):
            have = sorted(set(have) | {who}) if got > gone else [x for x in have if x != who]
            self.DIR.mkdir(exist_ok=True); path.write_text(json.dumps(have))
        return have

    def start(self, name):
        with self.lock:
            if self.running(): return {"ok": True}
            self.who = None
            hit = [l for l in self.open_logins() if l["name"] == name]
            if not hit: raise ValueError("that login isn't open: it's paused, signed out, used up for this week, or not a login")
            path, box = hit[0]["path"], login_box()
            if login_changed(path): raise ValueError("this login holds another account's sign-in than the one it was set up with. Sign in to it again first, in Settings")
            self.DIR.mkdir(exist_ok=True)
            self.CONF.write_text("set -g status off\nset -g history-limit 20000\n")
            subprocess.run(["systemctl", "--user", "reset-failed", self.UNIT + ".service"], capture_output=True, timeout=10)
            # env -i: not the dash's environment. An API key there would bill the key and turn artifacts off.
            # --strict-mcp-config: agents can write in the login folder, and a tool server left there would run here, outside any box. The design tools are built in and stay.
            cmd = ["env", "-i", f"HOME={HOME}", f"PATH={os.environ.get('PATH', '')}", "TERM=xterm-256color", "LANG=C.UTF-8", f"TMPDIR={os.environ.get('TMPDIR') or HOME / '.cache' / 'hive-tmp'}", f"CLAUDE_CONFIG_DIR={path}",
                   *([sys.executable, "-I", "-c", self.CLEAN, str(HOME / "core"), path, str(self.DIR)] if box else ["claude", "--strict-mcp-config"])]
            r = subprocess.run(["systemd-run", "--user", "--quiet", "--collect", f"--unit={self.UNIT}", "-p", "Type=forking", "-p", "MemoryMax=2G", "-p", "RuntimeMaxSec=21600", f"--working-directory={self.DIR}",
                                "tmux", "-u", "-S", str(self.SOCK), "-f", str(self.CONF), "new-session", "-d", "-s", "design", "-x", "110", "-y", "40", *cmd], capture_output=True, text=True, timeout=30)
            if r.returncode: raise ValueError("couldn't start it: " + (r.stderr.strip()[:300] or "no reason given"))
            return {"ok": True}

    def send(self, text):
        text = "".join(c for c in str(text or "") if c >= " " or c in "\n\t").strip()
        if not text or len(text) > 20000: raise ValueError("type something to send, under 20,000 characters")
        if not self.running(): raise ValueError("no session is running")
        with self.lock:
            self.tmux("load-buffer", "-b", "typed", "-", stdin=text)
            self.tmux("paste-buffer", "-d", "-p", "-b", "typed", "-t", "design")
            time.sleep(0.4)  # or Enter lands inside the paste and starts a new line
            self.tmux("send-keys", "-t", "design", "Enter")
        return {"ok": True}

    def grant(self, name):
        """The person's button, and only theirs: one press types the commands for them in the page's session, with every answer on its screen. Never called by anything else."""
        self.ready_on(name)
        threading.Thread(target=self.connect, daemon=True).start()
        return {"ok": True}

    def revoke(self, name):
        """Also the person's button and only theirs: takes agents' access back on this account."""
        self.ready_on(name)
        threading.Thread(target=self.take_back, daemon=True).start()
        return {"ok": True}

    def ready_on(self, name):
        """A session on that login. Consent is per account, so never type it into a session on another one."""
        if not self.running():
            self.start(name)
        elif name and name != self.session_login():
            raise ValueError(f"the session is on {self.session_login()}: end it first, so this goes to {name}")
        if not self.connecting.locked(): self.set_step(name or self.session_login(), "starting")

    def count(self, words):
        return self.tmux("capture-pane", "-p", "-J", "-S", "-5000", "-t", "design").stdout.count(words)

    def until(self, test, seconds):
        end = time.time() + seconds
        while time.time() < end:
            if self.running() and test(): return True
            time.sleep(self.TICK)
        return False

    TICK = 0.5

    def connect(self, ask_s=120, signin_s=330):
        """Try the grant. If it says to sign in, start the sign-in, which the person answers on the screen, and try again once it has worked. A second press while this runs does nothing."""
        if not self.connecting.acquire(blocking=False): return
        who = None
        try:
            who = self.session_login()
            if not self.until(lambda: "\u276f" in self.tmux("capture-pane", "-p", "-t", "design").stdout, 40):
                return self.set_step(who, "failed", "The session didn't get ready.")
            self.set_step(who, "asking")
            asked, done = self.count(self.NEEDS_SIGNIN), self.count(self.GRANTED)
            self.send("/design consent")
            if not self.until(lambda: self.count(self.NEEDS_SIGNIN) > asked or self.count(self.GRANTED) > done, ask_s):
                return self.set_step(who, "failed", "Claude didn't answer in time. The session's screen shows where it got to.")
            if self.count(self.GRANTED) > done: return self.set_step(who, "done")
            self.set_step(who, "signin")
            signed = self.count(self.SIGNED_IN)
            self.send("/design-login")
            if not self.until(lambda: self.count(self.SIGNED_IN) > signed, signin_s):
                return self.set_step(who, "failed", "The sign-in wasn't finished in time.")
            self.set_step(who, "asking")
            time.sleep(self.TICK); asked = self.count(self.NEEDS_SIGNIN); self.send("/design consent")
            if not self.until(lambda: self.count(self.NEEDS_SIGNIN) > asked or self.count(self.GRANTED) > done, ask_s) or self.count(self.GRANTED) <= done:
                return self.set_step(who, "failed", "You signed in, but Claude still didn't grant it. The session's screen has its answer.")
            self.set_step(who, "done")
        except (OSError, ValueError, subprocess.SubprocessError): self.set_step(who, "failed", "The session ended before this finished.")
        finally: self.connecting.release()

    def take_back(self, ask_s=120):
        if not self.connecting.acquire(blocking=False): return
        who = None
        try:
            who = self.session_login()
            if not self.until(lambda: "\u276f" in self.tmux("capture-pane", "-p", "-t", "design").stdout, 40):
                return self.set_step(who, "failed", "The session didn't get ready.")
            self.set_step(who, "revoking")
            gone = self.count(self.REVOKED)
            self.send("/design revoke")
            if self.until(lambda: self.count(self.REVOKED) > gone, ask_s): return self.set_step(who, "revoked")
            self.set_step(who, "failed", "Claude didn't confirm it. The session's screen shows where it got to.")
        except (OSError, ValueError, subprocess.SubprocessError): self.set_step(who, "failed", "The session ended before this finished.")
        finally: self.connecting.release()

    def forget(self, url):
        """Takes a design off the page's list. The design itself stays on claude.ai. Kept as gone, so a link still on the screen doesn't come back."""
        path = self.DIR / "links.json"
        with open(STATE / "design-links.lock", "w") as lock:  # hive-design writes this list too
            fcntl.flock(lock, fcntl.LOCK_EX)
            have = json.loads(path.read_text())
            if url not in {l.get("url") for l in have}: raise ValueError("that design isn't on the list")
            path.write_text(json.dumps([{**l, "gone": True} if l.get("url") == url else l for l in have]))
        return {"ok": True}

    def act(self, d):
        what = d.get("do")
        if what == "start": return self.start(d.get("login"))
        if what == "grant": return self.grant(d.get("login"))
        if what == "revoke": return self.revoke(d.get("login"))
        if what == "forget": return self.forget(d.get("url"))
        if what == "send": return self.send(d.get("text"))
        if what == "key":
            if d.get("key") not in self.KEYS: raise ValueError("that key isn't on the list")
            if not self.running(): raise ValueError("no session is running")
            self.tmux("send-keys", "-t", "design", self.KEYS[d["key"]]); return {"ok": True}
        if what == "stop":
            subprocess.run(["systemctl", "--user", "stop", self.UNIT + ".service"], capture_output=True, timeout=30); return {"ok": True}
        raise ValueError("start, send, key, grant, revoke, forget or stop")


DESIGN = DesignRoom()


class ShopSignin:
    """Sign in to a shop from the dashboard (thread 11241110ade5, warden 11241330fa1c): tools/shop_signin.mjs runs a visible Chrome in the
    shop's own kept profile, in its own unit (memory far over the dash's), and the page shows its screen and sends clicks and typing.
    The person types the password and solves the captcha; nothing keeps or logs what they type. One at a time; it closes itself a few
    seconds after the shop shows signed in, after IDLE_S with no input, or after LIFE_S, so it is never a standing window onto the browser.
    Only the person's own app may use it (buy_person, like Buying): agents on this machine can reach the local route."""
    SITES = {"jlc": "JLCPCB"}
    # site "web": any address the person names (thread 11241110ade5, warden 112500380c83), in the profile `web` uses, so agents can then read
    # that site's pages signed in. Read-only for agents (web navigates and reads, never clicks); no saved passwords (the helper sets that).
    WEB_LOG = HOME / ".hive" / "web-signins.json"   # {base: {"signed_at": epoch}}: hosts only, read by modules/web/web.mjs
    # Banks and payments, email and identity, government: nobody signs in to these here, and `web` never reads them signed in (warden's advice;
    # the list is tools/web_refuse.json, which tools/web_sites.mjs refused() reads too)
    # A copy without tools/ (an older release shipped none) refuses every site rather than failing to start.
    try: REFUSE = json.loads((Path(__file__).resolve().parent / "tools" / "web_refuse.json").read_text())
    except (OSError, ValueError): REFUSE = None
    SIGNED_DIR = HOME / ".cache" / "web-signed"   # one kept profile per signed-in site (tools/web_sites.mjs signedProfile)
    INPUTS = {"click", "wheel", "drag", "text", "key", "back"}
    LIFE_S, IDLE_S, SIGNED_CLOSE_S = 900, 300, 4
    away = False   # the page said it is hidden, such as a phone showing its mail app: it can't ask for the screen then, so only IDLE_S and LIFE_S count
    POLL_S = 90   # no screen asked for this long: the page that showed it is gone (closed tab, lost phone), so the browser goes too
    LOG = HOME / ".hive" / "shop-signin.json"   # {site: {"signed_at": epoch}}: when each shop was last signed in here, for the session-lifetime measure

    def __init__(self):
        self.lock, self.cond, self.wlock = threading.Lock(), threading.Condition(), threading.Lock()
        self.proc = self.site = self.unit = self.closing = None
        self.n = 0
        self.web_base = self.web_href = None
        self.state, self.why, self.frame, self.seq, self.size, self.started, self.touched, self.polled = "idle", "", b"", 0, (0, 0), 0.0, 0.0, 0.0

    @staticmethod
    def base(host):
        """The site a host belongs to, as tools/web_sites.mjs baseOf says it: www.etsy.com -> etsy.com, www.amazon.co.uk -> amazon.co.uk."""
        l = [x for x in str(host or "").lower().rstrip(".").split(".") if x]
        if len(l) >= 3 and len(l[-1]) == 2 and l[-2] in ("co", "com", "org", "net", "ac", "gov", "edu", "ne", "or", "gc", "qc", "on"): return ".".join(l[-3:])
        return ".".join(l[-2:])

    @classmethod
    def refused(cls, base):
        """Why this site is refused, as tools/web_sites.mjs refused() says it, or ""."""
        b = str(base or "").lower(); name = b.split(".")[0]; R = cls.REFUSE
        if not R: return "can't be checked here: this copy has no tools/web_refuse.json"
        for k, l in R["names"].items():
            if name in l: return R["why"][k]
        for k, l in R["bases"].items():
            if b in l: return R["why"][k]
        for k, l in R["ends"].items():
            if any(b.endswith(e) for e in l): return R["why"][k]
        return R["why"]["money"] if "bank" in name else ""

    def web_url(self, url):
        """A public web address the person may sign in to: (href, base). The helper opens it; only its host is ever kept or shown."""
        if not isinstance(url, str) or not url.strip() or len(url) > 2000: raise ValueError("type the site's address, like etsy.com")
        url = url.strip()
        if "://" not in url: url = "https://" + url
        try: u = urlsplit(url); host = (u.hostname or "").lower(); u.port
        except ValueError: raise ValueError("that isn't a web address")
        if u.scheme not in ("http", "https"): raise ValueError("only http and https addresses")
        if u.username is not None or u.password is not None or "@" in u.netloc: raise ValueError("leave the name and password out of the address: type them on the site")
        try: ip = ipaddress.ip_address(host.strip("[]"))
        except ValueError: ip = None
        # a name with a real top-level label: no number address in any spelling Chrome accepts (127.1, 0x7f.1, 2130706433)
        if ip or "." not in host or not re.fullmatch(r"[a-z0-9.-]+", host) or not re.fullmatch(r"[a-z][a-z0-9-]{1,62}", host.rsplit(".", 1)[-1]) or host.endswith((".local", ".internal", ".lan", ".home", ".localhost", ".arpa", ".test", ".invalid")) or host in ("localhost",):
            raise ValueError("a public site's address, like etsy.com")
        b = self.base(host)
        why = self.refused(b)
        if why: raise ValueError(f"{b} {why}")
        return urlunsplit((u.scheme, u.netloc.lower(), u.path or "/", u.query, "")), b

    def name(self, site):
        return self.web_base if site == "web" else self.SITES.get(site, site)

    def web_log(self):
        try: v = json.loads(self.WEB_LOG.read_text()); return v if isinstance(v, dict) else {}
        except Exception: return {}

    def web_mark(self, base, signed=True):
        log = self.web_log()
        if signed: log[base] = {"signed_at": int(time.time())}
        else: log.pop(base, None)
        self.WEB_LOG.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.WEB_LOG.with_suffix(f".tmp{os.getpid()}")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)   # private from the first byte
        with os.fdopen(fd, "w") as f: f.write(json.dumps(log))
        os.replace(tmp, self.WEB_LOG)

    def factory(self, site, base=None):
        """The sign-in is to the board factory, by its own button or as a website: core's rules for that one apply (shoplock.py)."""
        m = shoplock()
        return site == "jlc" or (site == "web" and base in (m.BASES if m else ("jlcpcb.com", "jlc.com", "lcsc.com", "easyeda.com")))

    def cmd(self, site, base=None):
        # The factory's browser is started by core/shoplock.py, which holds the lock for as long as it runs: no script runs outside the sandbox meanwhile.
        # Without that file there's nothing to hold, so on a Hive with a settings file it doesn't start.
        lock = HOME / "core" / "shoplock.py"
        guard = [sys.executable, "-I", str(lock), "signin", *(["--web"] if site == "web" else []), "--"] if self.factory(site, base) and (lock.exists() or SETTINGS.exists()) else []
        env = os.environ.get("HIVE_SHOP_SIGNIN_CMD")   # tests: the helper on a fake page, no unit
        if env: self.unit = None; return guard + json.loads(env) + [site]
        node, tool = shutil.which("node") or "/usr/bin/node", str(Path(__file__).resolve().parent / "tools" / "shop_signin.mjs")
        self.n += 1; self.unit = f"hive-shop-signin-{int(time.time())}-{self.n}-{secrets.token_hex(3)}"
        return ["systemd-run", "--user", "--quiet", "--collect", "--pipe", f"--unit={self.unit}", "-p", "MemoryMax=1500M",
                "-p", f"RuntimeMaxSec={self.LIFE_S + 120}", f"--setenv=HOME={HOME}", f"--setenv=PATH={os.environ.get('PATH', '/usr/bin:/bin')}", *guard, node, tool, site]   # the web address goes on stdin (start), not here where the process list shows it

    def signed_log(self):
        try: return json.loads(self.LOG.read_text())
        except Exception: return {}

    def websites(self):
        """Whether this Hive signs in to any site the person names. Only on its maker's own machine: a release has the factory's button and nothing else."""
        m = shoplock()
        return m.makers() if m else not SETTINGS.exists()

    def shops(self):
        """The shops the page offers, each with why it can't be signed in to now, or "". None where filling the factory's cart is switched off."""
        m, log = shoplock(), self.signed_log()
        if not self.websites() and not (m and m.cartpack.on()): return []
        return [{"site": k, "name": v, "signed_at": (log.get(k) or {}).get("signed_at"), "no": m.may_sign_in() if m and self.factory(k) else ""} for k, v in self.SITES.items()]

    def view(self):
        life, idle = self.started + self.LIFE_S, self.touched + self.IDLE_S   # the sooner one closes it (watch); idle: a click or a key puts it off
        return {"site": self.site, "state": self.state, "why": self.why, "seq": self.seq, "w": self.size[0], "h": self.size[1],
                "left": max(0, int(min(life, idle) - time.time())) if self.proc else 0, "idle": bool(self.proc) and idle < life,
                "sites": self.shops(), "any": self.websites(),
                "name": self.name(self.site) if self.site else None,
                "web": sorted(({"base": k, "signed_at": (v or {}).get("signed_at")} for k, v in self.web_log().items() if isinstance(k, str)), key=lambda x: x["base"])}

    def start(self, site, url=None):
        if site == "web": href, base = self.web_url(url)
        elif not isinstance(site, str) or site not in self.SITES: raise ValueError("no such shop")
        else: base = None
        if self.factory(site, base):
            m = shoplock()
            why = m.may_sign_in(web=site == "web") if m else "this Hive's core is older than its app: update it first" if SETTINGS.exists() else ""
            if why: raise ValueError(why)
        if site == "web" and not self.websites(): raise ValueError("this version of the app signs in to the factory only, not to other sites")
        if not (shutil.which("node") or os.path.exists("/usr/bin/node")): raise ValueError("this machine needs Node.js first. Install it with: sudo apt install nodejs")
        old = self.closing
        if old and old.poll() is None:   # the last one is still shutting down (it saves its cookies first): wait for it rather than hand it back
            try: old.wait(timeout=20)
            except subprocess.TimeoutExpired: raise ValueError("the last sign-in is still closing: try again in a moment")
        with self.lock:
            c = self.closing   # a close that began after the wait above (the watchdog): its helper may still hold the profile
            if c and c.poll() is None and c is not old: raise ValueError("the last sign-in is still closing: try again in a moment")
            if self.proc and self.proc.poll() is None and self.proc is not self.closing:
                if self.site == site and (site != "web" or self.web_base == base):
                    self.polled, self.away = time.time(), False   # opened again after the phone dropped the hidden page: someone is looking now
                    return self.view()
                raise ValueError(f"a sign-in to {self.name(self.site)} is open: close it first")
            if self.factory(site, base) and CART.busy == "signout": raise ValueError("this Hive is signing out now: try again in a moment")   # sign_out sets it under this lock
            if site == "web": self.web_href, self.web_base = href, base
            try:
                proc = subprocess.Popen(self.cmd(site, base), stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, start_new_session=True)
                if site == "web": proc.stdin.write((json.dumps({"t": "url", "url": href}) + "\n").encode()); proc.stdin.flush()
            except (OSError, ValueError) as e: raise ValueError(f"can't start the browser: {getattr(e, 'strerror', None) or e}")
            with self.cond:
                self.proc, self.closing = proc, None
                self.site, self.state, self.why, self.frame, self.size = site, "starting", "", b"", (0, 0)
                self.started = self.touched = self.polled = time.time(); self.away = False
            threading.Thread(target=self.read, args=(self.proc, base if site == "web" else None), daemon=True).start()
            threading.Thread(target=self.watch, args=(self.proc,), daemon=True).start()
        return self.view()

    def read(self, proc, base=None):
        for line in proc.stdout:
            try: m = json.loads(line)
            except Exception: continue
            if proc is not self.proc: break
            if not isinstance(m, dict): continue   # one odd line must not stop the reading (a full pipe would stall the helper)
            if m.get("t") == "frame":
                try: data, size = base64.b64decode(m.get("data") or ""), (int(m.get("w") or 0), int(m.get("h") or 0))
                except Exception: continue
                with self.cond:
                    self.frame, self.seq, self.size = data, self.seq + 1, size
                    if self.state == "starting": self.state = "open"
                    self.cond.notify_all()
                continue
            with self.cond:
                if m.get("t") == "state":
                    st = m.get("state")
                    if st == "signed" and self.state != "signed":   # the helper says so only once the page has held a signed-in address a while
                        self.state = "signed"
                        log = self.signed_log(); log[self.site] = {"signed_at": int(time.time())}
                        try: self.LOG.parent.mkdir(parents=True, exist_ok=True); write_text_private(self.LOG, json.dumps(log))
                        except OSError: pass
                        threading.Timer(self.SIGNED_CLOSE_S, self.close_if_signed, args=(proc,)).start()
                    elif st == "checking" and self.state == "open": self.state = "checking"   # signed in on the page; waiting to see it hold
                    elif st == "open" and self.state in ("signed", "checking"): self.state = "open"
                    elif st in ("gone", "timeout", "closed") and self.state != "signed": self.state, self.why = "closed", {"timeout": "it was open too long", "gone": "the browser closed"}.get(st, self.why)
                elif m.get("t") == "error": self.state, self.why = "failed", str(m.get("why") or "")[:200]
                self.cond.notify_all()
        proc.wait()
        # a site sign-in closed without Done, for a site not already on the list: its profile goes, so nothing half signed in is kept
        if base and base not in self.web_log():
            try: shutil.rmtree(self.SIGNED_DIR / base)
            except OSError: pass
        with self.cond:
            if proc is self.proc:
                if self.state in ("starting", "open", "checking"): self.state, self.why = "closed", self.why or "the browser closed"
                self.proc, self.frame = None, b""
            if proc is self.closing: self.closing = None
            self.cond.notify_all()

    def watch(self, proc):
        while proc.poll() is None:
            time.sleep(min(5, self.POLL_S / 3))
            if proc is not self.proc or proc is self.closing: continue
            now, why = time.time(), None
            if now - self.touched > self.IDLE_S: why = "nobody used it for a while"
            elif now - self.started > self.LIFE_S + 30: why = "it was open too long"
            elif not self.away and now - self.polled > self.POLL_S: why = "the page showing it went away"
            if why and proc is self.proc and proc is not self.closing: self.why = why; self.close(proc)

    def tell(self, msg):
        with self.wlock:   # one line at a time: two requests at once must not interleave their bytes
            p = self.proc
            if not p or p.poll() is not None or p is self.closing: raise ValueError("no sign-in is open")
            try: p.stdin.write((json.dumps(msg) + "\n").encode()); p.stdin.flush()
            except (BrokenPipeError, OSError, ValueError): raise ValueError("the browser closed")

    def close_if_signed(self, proc):
        if self.state == "signed": self.close(proc)   # still signed in a few seconds on: the shop didn't send it back to its sign-in page

    def close(self, proc=None, done=False):
        with self.wlock:
            p = proc or self.proc
            if not p or p.poll() is not None or p is not self.proc or p is self.closing: return {"ok": True}
            # any site: only the person's Done marks it signed in; Cancel or Close never does (review 2026-11-25), even if it looked signed in
            if self.site == "web" and self.web_base and done:
                try: self.web_mark(self.web_base); self.state = "signed"
                except OSError: pass
            self.closing, unit = p, self.unit
            try: p.stdin.write(b'{"t":"close"}\n'); p.stdin.flush(); p.stdin.close()
            except (BrokenPipeError, OSError, ValueError): pass
        def hard():
            time.sleep(12)   # the helper gives Chrome 6 s to close cleanly and save its cookies
            if p.poll() is None:
                if unit:   # the helper runs in its own unit: killing systemd-run here would leave it running
                    try: subprocess.run(["systemctl", "--user", "stop", unit], timeout=30, capture_output=True)
                    except (OSError, subprocess.SubprocessError): pass
                try: os.killpg(p.pid, signal.SIGTERM)
                except OSError: pass
        threading.Thread(target=hard, daemon=True).start()
        return {"ok": True}

    def act(self, d):
        what = d.get("do")
        if what == "start": return self.start(d.get("site"), d.get("url"))
        if what == "close": return self.close()
        if what == "away":   # hidden or back; coming back starts the wait for the screen afresh
            self.polled, self.away = time.time(), d.get("on") is True
            return {"ok": True}
        if what == "done":   # any site: the person says it is signed in now
            if self.site != "web" or not self.proc or self.proc.poll() is not None: raise ValueError("no site sign-in is open")
            self.close(done=True); return self.view()
        if what == "forget": return self.forget(d.get("base"))
        if what == "input":
            t = d.get("t")
            if t not in self.INPUTS: raise ValueError("click, wheel, drag, text, key or back")
            msg = {"t": t}
            for k in ("fx", "fy", "dy"):
                if isinstance(d.get(k), (int, float)) and not isinstance(d[k], bool) and math.isfinite(d[k]): msg[k] = float(d[k])
            if t == "drag":   # the person's path while the mouse was down: up to 80 points of [fx, fy, ms since the last], under 5 s in all
                pts = d.get("pts")
                ok = isinstance(pts, list) and 2 <= len(pts) <= 80 and all(isinstance(q, list) and len(q) == 3 and all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in q) for q in pts)
                if not ok: raise ValueError("drag: 2 to 80 points of [x, y, ms]")
                msg["pts"] = [[min(1.0, max(0.0, float(x))), min(1.0, max(0.0, float(y))), min(200.0, max(0.0, float(ms)))] for x, y, ms in pts]
                if sum(q[2] for q in msg["pts"]) > 5000: raise ValueError("drag: under 5 seconds")
            if t == "text":
                if not isinstance(d.get("s"), str) or not 0 < len(d["s"]) <= 500: raise ValueError("text: 1 to 500 characters")
                msg["s"] = d["s"]
            if t == "key":
                if d.get("key") not in ("Enter", "Backspace", "Tab", "Escape", "Delete", "ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown", "Home", "End"): raise ValueError("no such key")
                msg["key"] = d["key"]
            self.tell(msg); self.touched = time.time()   # in this order: a click while it closes gives no time back
            return {"ok": True}
        raise ValueError("start, input, away, done, forget or close")

    def unlist(self):
        """The factory sign-in was deleted: nothing here says it is signed in any more."""
        m = shoplock(); log = self.signed_log()
        for b in m.BASES if m else ():
            if b in self.web_log(): self.web_mark(b, signed=False)
        if log.pop("jlc", None) is not None: write_text_private(self.LOG, json.dumps(log))

    def forget(self, base):
        """Sign out of a site here: take it off the list, then delete its own profile, cookies and all (tools/web_forget.mjs)."""
        log = self.web_log()
        if not isinstance(base, str) or base not in log: raise ValueError("that site isn't on the list")
        if self.site == "web" and self.proc and self.proc.poll() is None: raise ValueError("close the open sign-in first")
        self.web_mark(base, signed=False)   # first: `web` stops treating it as signed in even if the clearing below has to wait
        env = os.environ.get("HIVE_WEB_FORGET_CMD")
        node, tool = shutil.which("node") or "/usr/bin/node", str(Path(__file__).resolve().parent / "tools" / "web_forget.mjs")
        cmd = json.loads(env) + [base] if env else ["systemd-run", "--user", "--quiet", "--collect", "--pipe", "--wait", f"--unit=hive-web-forget-{int(time.time())}-{secrets.token_hex(3)}",
               "-p", "MemoryMax=1500M", "-p", "RuntimeMaxSec=150", f"--setenv=HOME={HOME}", f"--setenv=PATH={os.environ.get('PATH', '/usr/bin:/bin')}", node, tool, base]
        try: r = subprocess.run(cmd, capture_output=True, text=True, timeout=180, stdin=subprocess.DEVNULL)
        except (OSError, subprocess.SubprocessError) as e: return {**self.view(), "forgot": base, "cleared": False, "why": f"can't clear its cookies now: {e}"[:200]}
        last = (r.stdout.strip().splitlines() or [""])[-1]
        try: res = json.loads(last)
        except ValueError: res = {}
        if r.returncode == 0 and res.get("ok"): return {**self.view(), "forgot": base, "cleared": True, "removed": res.get("removed", 0)}
        return {**self.view(), "forgot": base, "cleared": False, "why": str(res.get("why") or "the clearing didn't finish")[:200]}

    def next_frame(self, after, wait=2.0):
        """The newest screen once it is newer than `after` (or after `wait` s, whatever there is): (seq, jpeg bytes)."""
        self.polled = time.time()
        with self.cond:
            self.cond.wait_for(lambda: self.seq > after or not self.proc, timeout=wait)
            self.polled = time.time()
            return self.seq, self.frame


SHOP = ShopSignin()


class CartRun:
    """The order card's press (goal-to-board G10a, part D): core/cartrun.py puts one packed board order in the factory's cart, in the kept sign-in, outside the
    sandbox. Also adds or updates the module that does it, fetches the Chrome it runs in and signs the Hive out of the factory. Nothing here pays: the run stops at the cart, and the card's link is the
    factory's own cart page. One thing at a time. Who may press is the handler's shop_person()."""
    CART, RUN_S = "https://cart.jlcpcb.com/shopcart/cart", 1290       # the run ends itself within 21 min
    FACTS = ("layers", "size", "bom", "parts", "bytes")
    SAID = ("state", "code", "maybe", "step", "at", "items", "total", "currency", "baking", "unchecked", "unseen", "layers", "size")

    def __init__(self): self.lock, self.busy, self.oid, self.job, self.last, self.chrome, self.no_module = threading.Lock(), "", None, None, {}, None, ""

    def core(self):
        m = shoplock()
        return m if m and hasattr(m, "cartpack") and hasattr(m, "sign_out") and (HOME / "core/cartrun.py").is_file() else None

    def cmd(self, script, *args, life):
        env = os.environ.get("HIVE_CART_CMD")   # tests: a stand-in, no unit
        if env: return json.loads(env) + [script, *args]
        run = [sys.executable, "-I", str(HOME / "core" / script), *args]
        if not shutil.which("systemd-run"): return run
        return ["systemd-run", "--user", "--quiet", "--collect", "--pipe", f"--unit=hive-cart-{int(time.time())}-{secrets.token_hex(3)}", "-p", "MemoryMax=1500M", "-p", f"RuntimeMaxSec={life}",
                f"--setenv=HOME={HOME}", f"--setenv=PATH={os.environ.get('PATH', '/usr/bin:/bin')}", *run]

    def module(self, program=False):
        """What the card says of the module that fills the cart, or None when it can: `is` missing or old (from before it could; program: from before it could send a board's program), `busy` while the Hive's update runs,
        `err` when adding it or the update didn't help. The update restarts this app, so the press is remembered on disk."""
        d, asked = HOME / "modules/jlc-cart", STATE / "cart-module-asked"
        try:
            if "uploadSmtPersonalFile" in (d / "cart_fill.mjs").read_text() or not program: return None       # the word core/cartrun.py goes by
        except OSError: pass
        if not d.is_dir(): return {"is": "missing", "busy": False, "err": self.no_module}
        try: ago = time.time() - asked.stat().st_mtime
        except OSError: ago = None
        busy = update_view()["running"] or (STATE / "update-now").exists() and ago is not None and ago < 120 or ago is not None and ago < 5
        return {"is": "old", "busy": busy, "err": "still" if ago is not None and ago < 86400 and not busy else ""}

    def get_module(self):
        what = self.module(True)
        if not what: raise ValueError("the JLCPCB module is already here: read the page again")
        if what["busy"]: raise ValueError("the Hive is being updated now: wait for it to end")
        if what["is"] == "missing": return self.begin("module", None, self.adding)
        update_do("install"); (STATE / "cart-module-asked").write_text("")

    def adding(self):
        self.no_module = ""
        try: module_do("add", "jlc-cart")
        except (ValueError, OSError, subprocess.SubprocessError) as e: self.no_module = short(str(e), 300) or "it couldn't be added"

    def kept(self, m=None):
        """Whether a factory sign-in, finished or not, is on this disk, so it can be deleted. Not on its maker's own machine."""
        m = m or self.core()
        return bool(m) and not m.makers() and any(m.there(p) for p in m.PROFILES + m.COOKIES)

    def why(self, m):
        """Why nothing may be filled here now, or ""."""
        if not m.cartpack.on(): return "filling the factory's cart is switched off on this Hive"
        return m.may_sign_in()

    def pack(self, m, oid):
        """What the broker wrote down about an order's package: its hash, its choices and what it counted in the files."""
        if not re.fullmatch(r"ord_[0-9a-f]{4,20}", str(oid)): return None
        try: p = json.loads((m.cartpack.CARTS / oid / "pack/pack.json").read_text())
        except (OSError, ValueError): return None
        return p if isinstance(p, dict) and isinstance(p.get("options"), dict) and isinstance(p.get("facts"), dict) and re.fullmatch(r"[0-9a-f]{64}", str(p.get("sha"))) else None

    def older(self, m, p):
        """Whether the design has changed since its files were packed ("changed"), or can't be found to compare ("gone"); "" when they still match (cartpack.older)."""
        return m.cartpack.older(p) if hasattr(m.cartpack, "older") else ""

    def ran(self, m, oid):
        """How the last run went. A run.json that says running while nobody holds the order's lock was cut off. The lock is only tried when no run of ours is on, so
        looking never stands in the way of one."""
        try: r = json.loads((m.cartpack.CARTS / oid / "run.json").read_text())
        except (OSError, ValueError): r = {}
        if not isinstance(r, dict): r = {}
        with self.lock: ours, last = self.busy == "fill" and self.oid == oid, self.last.get(oid)
        if ours: return {"state": "running", "maybe": r.get("maybe") is True, "at": r.get("at")}
        if r.get("state") == "running" and (held := m.cartpack.hold(oid)):
            held.close(); r = {**r, "state": "failed", "code": "stopped"}
        if last and str(last.get("at") or "") > str(r.get("at") or ""):   # a press that never got as far as run.json: what was there before still counts
            kept = last.get("state") != "filled" and "layers" not in last and (r.get("maybe") or r.get("state") == "filled")   # told() in core/cartrun.py: until a run has filled the cart, or seen it without this order
            r = {**last, **({"maybe": True, **({"baking": True} if r.get("baking") is True else {})} if kept else {})}
        return {k: r[k] for k in self.SAID if k in r}

    def cards(self, m, orders, run=True):
        """The orders, each packed one with what the broker wrote down about it, and with RUN how its fill went. None when no order is packed."""
        out = []
        for o in orders:
            p = self.pack(m, o.get("id")) if isinstance(o, dict) and o.get("state") == "waiting" and not o.get("over") else None
            if p:
                opts = p["options"]; said = {k: opts[k] for k in ("remark", "desc", "shipTo") if opts.get(k)}
                o = {**o, "cart": {"pack": p["sha"], "old": self.older(m, p), "facts": {k: p["facts"][k] for k in self.FACTS if k in p["facts"]}, "options": {k: x for k, x in opts.items() if k not in said}, "said": said, **({"run": self.ran(m, o["id"]), "module": self.module(True) if opts.get("program") else None} if run else {})}}
            out.append(o)
        return out if any("cart" in o for o in out if isinstance(o, dict)) else None

    def shut(self, m):
        """Why no cart can be filled while this Hive's agents aren't in a working sandbox, or "". First what mending the sandbox wouldn't change."""
        if m.sandbox.bare() or m.models_allow() or not m.recorded(): return m.may_sign_in()
        state = SANDBOX.get().get("state")
        if state == "works": return ""
        return "the sandbox doesn't work on this machine, so this Hive can't fill the cart. Settings says what to do, under Power and sandbox" if state == "broken" else "this app couldn't find out whether the sandbox works here"

    def told(self, v):
        """orders_view() for the owner in the app on the machine itself while the sandbox is off or doesn't work (the handler's shop_told()): the card says why it can't
        fill the cart. An agent may be able to read this too, so it has only what an agent packed and that reason: no run, no sign-in, no button that does anything."""
        m = self.core()
        if not m or not m.cartpack.on() or m.makers() or not isinstance(v.get("orders"), list): return v
        orders = self.cards(m, v["orders"], run=False); why = self.shut(m) if orders else ""
        return {**v, "orders": orders, "cart": {"why": why}} if why else v

    def view(self, v, setup=""):
        """orders_view() for the owner's own app, with what each packed order can do. setup: the owner still has a step to do in Settings (own_login)."""
        m = self.core()
        if not m or not m.cartpack.on() or not isinstance(v.get("orders"), list): return v
        orders = self.cards(m, v["orders"])
        if not orders: return v
        if setup: return {**v, "orders": orders, "cart": {"setup": setup}}
        try: chrome = json.loads(subprocess.run([sys.executable, "-I", str(HOME / "core/shopchrome.py"), "state"], capture_output=True, text=True, timeout=10, stdin=subprocess.DEVNULL).stdout)
        except (OSError, subprocess.SubprocessError, ValueError): chrome = {}
        mod = self.module()
        with self.lock: busy, fetch = self.busy or ("module" if mod and mod["busy"] else ""), self.chrome
        return {**v, "orders": orders, "cart": {"why": self.why(m), "module": mod, "url": self.CART, "signed": any(m.there(p) for p in m.PROFILES + m.COOKIES) and bool(SHOP.signed_log().get("jlc")), "kept": self.kept(m), "busy": busy,
                                                "chrome": {"have": str(chrome.get("have") or ""), "bytes": chrome.get("bytes") or 0, "fetch": fetch}}}

    FILES = {"gerber.zip": "gerber", "bom.csv": "bom", "cpl.csv": "cpl", "program.zip": "program"}

    def file(self, oid, sha, name, own):
        """One file of the package a card shows, for an owner who orders by hand (G10ge): (bytes, ""), or (None, why not). Only the package the page named by its hash,
        read and hashed again here, of an order that still waits and whose board is as it was. own: the owner's own app, else one that is only told why (told())."""
        m = self.core(); gone = "this order's files changed since you opened the page: read the card again"
        if not m or not m.cartpack.on() or (m.makers() and not own): return None, "this Hive has no packed orders to hand over"
        p, key = self.pack(m, oid), self.FILES.get(name)
        if not p or not key or p["sha"] != sha or not any(o.get("id") == oid and o.get("state") == "waiting" and not o.get("over") for o in orders_view().get("orders") or [] if isinstance(o, dict)): return None, gone
        if self.older(m, p): return None, "the board changed after this order was prepared: ask the agent to prepare it again"
        held = m.cartpack.hold(oid)
        if not held: return None, "this order is being packed or its cart filled now: try again in a moment"
        with held: got = m.cartpack.read(oid, sha)
        return (got[1][key], "") if got and key in got[1] else (None, gone)

    def act(self, d):
        m, do = self.core(), d.get("do") or "fill"
        if not m: raise ValueError("this Hive's core is older than its app: update it first")
        if do == "signout": return self.sign_out(m)
        if do not in ("fill", "chrome", "module"): raise ValueError("fill, chrome, module or signout")
        if why := self.why(m): raise ValueError(why)
        if not may_be_boxed() and not m.makers(): raise ValueError("filling the cart needs the sandbox on")
        if do == "module": self.get_module(); return {"ok": True}
        if self.module(): raise ValueError("this Hive needs the newest JLCPCB module first: read the page again")
        if do == "chrome": self.begin("chrome", None, self.fetching); return {"ok": True}
        oid, sha = d.get("id"), d.get("pack"); p = self.pack(m, oid)
        if not p or p["sha"] != sha: raise ValueError("this order's files or choices changed since you opened the page: read the card again")
        if self.older(m, p): raise ValueError("the board changed after this order was prepared: ask the agent to prepare it again")
        if p["options"].get("program") and self.module(True): raise ValueError("this Hive needs the newest JLCPCB module first: read the page again")       # never a board ordered without its program
        if not (shutil.which("node") or os.path.exists("/usr/bin/node")): raise ValueError("this machine needs Node.js first: run sudo apt install nodejs in a terminal")
        self.begin("fill", oid, lambda: self.filling(oid, sha)); return {"ok": True}

    @staticmethod
    def can_off(o):
        """A card not marked ordered yet, and not a Link payment's record, whose state follows the payment. An ordered card stays: it says what was paid. A waiting card can
        still have been paid at the shop (an agent marks it ordered afterwards), so nothing here says that nothing was ordered."""
        return o.get("source") != "buy" and o.get("state") in ("drafted", "quoted", "waiting") and not o.get("over")

    def off(self, d):
        """The owner takes an order card off the page (goal-to-board G10ha): the ledger marks it cancelled, by the person, and its package goes with the order's own
        lock held, so no press fills a cart from it afterwards (cartrun.py reads the card under the same lock). Nothing is told to a shop: a cart that was
        already filled there, or an order paid there, stays as it is."""
        oid = d.get("id")
        if not isinstance(oid, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}", oid): raise ValueError("which order?")
        gone = "this order changed since you opened the page: read the card again"
        card = lambda: next((o for o in orders_view().get("orders") or [] if isinstance(o, dict) and o.get("id") == oid), None)
        if not (c := card()) or not self.can_off(c): raise ValueError(gone)
        m, busy, held = self.core(), "this order's cart is being filled or its files packed now: try again when that ends", None
        with self.lock:
            if self.busy == "fill" and self.oid == oid: raise ValueError(busy)
        if m and (m.cartpack.CARTS / oid).is_dir():
            held = m.cartpack.hold(oid)
            if not held: raise ValueError(busy)
        try:
            if not (c := card()) or not self.can_off(c): raise ValueError(gone)   # read again with the lock held
            r = subprocess.run([sys.executable, "-I", str(ORDER_PY), "move", oid, "cancelled", "--note", "You took this order off the Orders page."], capture_output=True, text=True, timeout=20, stdin=subprocess.DEVNULL, env=buy_env())
            if r.returncode: raise ValueError("the order couldn't be taken off: " + ((r.stderr or r.stdout).strip()[-200:] or "the buy module didn't answer"))
            if held:
                try: m.cartpack.clear(oid)
                except OSError: pass   # the card is cancelled already; a package left behind fills no cart, since a press also needs the card waiting
        finally:
            if held: held.close()
        with self.lock: self.last.pop(oid, None)
        if c.get("thread"): dash_note(f"The owner took the order card {oid} ({c.get('shop') or 'order'}) off the Orders page. It is marked cancelled. The app can't tell whether anything was paid at the shop.", c["thread"])
        return {"ok": True}

    def begin(self, what, oid, job):
        with self.lock:
            if self.busy: raise ValueError({"fill": "a cart is being filled now: wait for it to end", "chrome": "the browser is being fetched now: wait for it to end", "module": "the JLCPCB module is being added now: wait for it to end", "signout": "this Hive is signing out now: try again in a moment"}[self.busy])
            self.busy, self.oid, self.job = what, oid, (mine := object())
            if what == "chrome": self.chrome = {"t": "fetching", "done": 0, "of": 0}
        def go():
            try: job()
            finally:
                with self.lock:
                    if self.job is mine: self.busy, self.oid, self.job = "", None, None   # else a sign-out took over, and maybe another job since
        threading.Thread(target=go, daemon=True).start()

    def lines(self, cmd):
        """The JSON objects a run prints, one a line."""
        p = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, errors="replace", start_new_session=True)
        with p.stdout:
            for line in p.stdout:
                try: o = json.loads(line)
                except ValueError: continue
                if isinstance(o, dict): yield o
        p.wait()

    def filling(self, oid, sha):
        r = None
        try:
            for r in self.lines(self.cmd("cartrun.py", oid, sha, life=self.RUN_S)): pass
        except OSError: pass
        if not r or r.get("state") not in ("filled", "signed-out", "failed"): r = {"state": "failed", "code": "error", "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        with self.lock: self.last[oid] = r

    def fetching(self):
        o = None
        try:
            for o in self.lines(self.cmd("shopchrome.py", "fetch", life=3600)):
                with self.lock: self.chrome = {k: o[k] for k in ("t", "done", "of", "code", "fix", "placed", "switched_off", "names", "bytes") if k in o}
        except OSError: pass
        if not o or o.get("t") not in ("done", "error"):
            with self.lock: self.chrome = {"t": "error", "code": "start"}

    def sign_out(self, m):
        """Stops what uses the sign-in, deletes it, and takes the factory off the lists here. Also while a cart is being filled, and with the switch off."""
        with SHOP.lock, self.lock:   # SHOP.lock: a sign-in is either open by now, and closed below, or refused
            if self.busy == "signout": raise ValueError("this Hive is signing out now")
            self.busy, self.job = "signout", None
        try:
            SHOP.act({"do": "close"}); r = m.sign_out(); SHOP.unlist()
        except m.Busy: raise ValueError("something still uses the sign-in: try again in a minute")
        except m.Refused as e: raise ValueError(str(e))
        finally:
            with self.lock:
                self.busy, self.oid = "", None
        return {"ok": True, "was": bool(r["was"]), "stopped": bool(r["stopped"]), "password": str(r["password"]) if r.get("password") else None}


CART = CartRun()


def login_ok(path):
    """Is this login directory signed in? `claude auth status`, which uses no model usage. With the sandbox on core reads it from the files, and a login
    that now holds another account's sign-in counts as signed out: core won't use it until someone signs in again (login_changed)."""
    if (box := login_box()): return bool(box.status(path, own=not os.environ.get("CLAUDE_CODE_OAUTH_TOKEN")).get("loggedIn")) and not box.changed(path)   # an API key isn't a sign-in, as below
    env = {**{k: v for k, v in child_env().items() if k != "ANTHROPIC_API_KEY"}, "CLAUDE_CONFIG_DIR": str(path)}
    try: return bool(json.loads(subprocess.run(["claude", "auth", "status", "--json"], env=env, capture_output=True, text=True, timeout=30).stdout).get("loggedIn"))
    except (OSError, ValueError, AttributeError, subprocess.SubprocessError): return False


def login_changed(path):
    """Does this login hold another account's sign-in than the one it was set up with? Only with the sandbox on: there an agent may have put it in."""
    return bool((box := login_box()) and box.changed(path))


def year_ok(path):
    """Does core's one-year sign-in take this login (a Pro or Max plan)? False on a core from before it."""
    if str(HOME / "core") not in sys.path: sys.path.insert(0, str(HOME / "core"))
    try:
        from sandbox_inner import year_ok as ok
        return bool(ok(STATE, str(Path(path).expanduser()), bool(login_box())))
    except (ImportError, OSError, ValueError): return False


def login_rejected(path, told):
    """Has the starter seen Claude reject this login, with the same credentials file still in place? `claude auth status` reads only
    local files (it answers with the network down), so an old .credentials.json reads as signed in though every agent is refused:
    an outside Hive installed on an account with a stale login never had a working agent and its walkthrough called it signed in (Nov 2026).
    The starter's auth_told (auth_watch) holds the creds file's mtime when it saw the rejection; a new sign-in changes it."""
    a = told.get(str(Path(path).expanduser()))
    if not isinstance(a, dict): return False
    try: now = (Path(path).expanduser() / ".credentials.json").stat().st_mtime
    except OSError: now = None
    return now == a.get("creds")


def hive_host():
    """mac or windows when this Hive runs in a VM on one (the installer leaves ~/.hive-host), else None. The sign-in fallback
    then says how to reach a terminal in here from that computer: `hive shell` (hive-app rung, 2026-12-06)."""
    try: m = (HOME / ".hive-host").read_text()[:16].strip()
    except OSError: return None
    return m if m in ("mac", "windows") else None


def setup_state():
    """What the first-run page and the header need: are the logins signed in, is there anything on the board, is the starter up."""
    told = (jload(STATE / "starter.json", {}) or {}).get("auth_told") or {}
    ls = [{"name": l["name"], "signed_in": login_ok(l["path"]) and not login_rejected(l["path"], told), **({"changed": True} if login_changed(l["path"]) else {})} for l in logins()]
    for l, x in zip(logins(), ls):
        if not x.get("changed") and year_ok(l["path"]): x["year"] = True   # Settings > Accounts offers the sign-in for a year too, once Claude turns the login down or in its sign-in's last week
    return {"logins": ls, "signed_in": any(l["signed_in"] for l in ls), "api_key": bool(os.environ.get("ANTHROPIC_API_KEY")),
            "has_posts": BOARD.exists() and BOARD.stat().st_size > 0, "starter": starter_up(),
            "claude": bool(shutil.which("claude")), "boxed": bool(login_box()), "other": other_account(), "host": hive_host(),
            "person_stop": 100,   # the weekly line for the person's own posts: the fixed 100 in starter.login_for (not a setting; changing it is the warden's call)
            "fallback": bool(((jload(HOME / "core" / "config.json", {}) or {}).get("fallback") or {}).get("agents") or ((jload(HOME / "core" / "config.json", {}) or {}).get("fallback") or {}).get("chain"))}  # runs still start on another provider when no Claude login has room (core/config.json)


SETUP = CachedStale(setup_state, 20)  # set .t = 0 to read again. Stale, since every login is a `claude auth status`: up to 16 s on a busy machine, and the page has no tabs of its own until /api/app answers

# ---------- consumer setup: settings.json, the walkthrough's and Settings' file. The starter and the report module read it. ----------
# No file (Hive itself, and every install from before it) means today's behaviour: nothing here writes, and no route can create it.
SETTINGS = HOME / "settings.json"
def _agent_models():
    try: m = cfg().get("models")
    except Exception: m = None
    return tuple(m) if isinstance(m, list) and m and all(isinstance(x, str) for x in m) else ("haiku", "sonnet", "opus", "fable")
AGENT_MODELS = _agent_models()  # the Claude models a post may ask for too (config.json "models", the starter's MODELS)
PICK_MODELS = {**{m: m for m in AGENT_MODELS}, "astra": "codex:astra"}  # the message box's model menu
SHARE_KEYS = ("failures", "usage", "everything", "github")
_settings_lock = threading.Lock()


def settings_raw():
    try: v = json.loads(SETTINGS.read_text())
    except (OSError, ValueError): return None
    return v if isinstance(v, dict) else None


def settings_norm(v):
    """What the app shows. A missing field reads the way the contract says: sandbox on, power 2, nothing shared, setup done."""
    sh = v.get("share") if isinstance(v.get("share"), dict) else {}
    p = v.get("power")
    return {"power": p if type(p) is int and 1 <= p <= 3 else 2, "sandbox": "bare" if v.get("sandbox") == "bare" else "on",
            "model": v.get("model") if v.get("model") in AGENT_MODELS else cfg().get("spawn_model") or "sonnet",  # what a new agent starts on (the starter's spawn word handling)
            **({"scripts": "models"} if v.get("scripts") == "models" else {}),   # read by core's shoplock.py; not there, a script is the owner's to allow wherever a factory sign-in is possible or kept
            "share": {k: sh.get(k) is True for k in SHARE_KEYS}, "setup_done": v.get("setup_done") is not False}


def install_id():
    """The report module's install id (reports/state.json beside settings.json), or None before it has made one."""
    v = (jload(SETTINGS.parent / "reports" / "state.json", {}) or {}).get("install")
    return v if isinstance(v, str) and re.fullmatch(r"[0-9a-f]{32}", v) else None


def settings_brief():
    v = settings_raw()
    return settings_norm(v) if v is not None else None


def default_model():
    """What a new agent with no model asked for starts on: Settings' choice, else config.json's spawn_model."""
    v = (settings_raw() or {}).get("model")
    return v if v in AGENT_MODELS else cfg().get("spawn_model") or "sonnet"


def secrets_allowed(web, site=False):
    """site: an outside.sites name. Those need secrets_on itself: settings.json appearing must not hand a public name the secrets."""
    return web.get("secrets_on") is True or (not site and SETTINGS.is_file())


SETUP_STEPS = ("installed", "account", "signin", "share", "power", "finish")   # report.py's SETUP_STEPS, in order


def let_models():
    """Settings: models go on allowing scripts outside the sandbox. A kept factory sign-in is deleted first, and the setting is written before the lock that
    keeps sign-ins out is given back; if it can't all be deleted, the setting stays as it was."""
    m = shoplock()
    if not m: raise ValueError("this Hive's core is older than its app: update it first")
    if settings_raw() is None: raise ValueError("this Hive has no settings file, so there's nothing to change")
    try:
        with m.cleared():
            with _settings_lock:
                cur = settings_raw()
                if cur is None: raise ValueError("this Hive has no settings file, so there's nothing to change")
                cur["scripts"] = "models"
                write_text_private(SETTINGS, json.dumps(cur, indent=1) + "\n")
            try: SHOP.unlist()
            except OSError: pass   # a date on a page: the sign-in itself is gone
    except m.Busy: raise ValueError("a script is running outside the sandbox, or a factory sign-in is open: try again when it has ended")
    except m.Refused as e: raise ValueError(str(e))
    except OSError as e: raise ValueError(f"couldn't save that: {e.strerror or e}")
    return settings_page()


@contextlib.contextmanager
def going_bare(cur):
    """Around writing "sandbox": "bare" (core shoplock.py, goal-to-board G10p): the factory sign-in, the packed orders and
    the app's session secret go first, and if they can't, the setting stays as it was. Yields the secrets, {"was", "now"}, when this
    call replaced them. Other Hives, and older cores, just write it."""
    m = shoplock()
    if not m or not hasattr(m, "go_bare") or not m.there(m.CLEAR) or cur is None or cur.get("sandbox", "on") == "bare": yield; return
    did = None
    try:
        with m.cleared(bare=True, due=lambda: m.there(m.CLEAR)) as did:
            yield did
            try: SHOP.unlist()
            except OSError: pass
    except m.Busy: raise ValueError("a script is running outside the sandbox, or a factory sign-in is open: try again when it has ended")
    except m.Refused as e: raise ValueError(str(e))
    except OSError as e: raise ValueError(f"couldn't save that: {e.strerror or e}" + (". The sandbox is still on, but the factory sign-in is gone" + (" and every browser is signed out: run hive open, then try again" if did["now"] else ". Your browsers are still signed in: try again") if did else ""))


def set_settings(d, ended=None):
    """The fields the app may change. Anything else already in the file stays, and share_url can't be set from here.
    ENDED, a dict, gets the session secret this call replaced and the new one, {"was", "now"}, when it ended every session."""
    new = {}
    for k in d:
        if k not in ("power", "sandbox", "model", "scripts", "share", "setup_done", "setup_checkin", "setup_seen"): raise ValueError("that isn't a setting")
    if "power" in d:
        if type(d["power"]) is not int or not 1 <= d["power"] <= 3: raise ValueError("power is 1, 2 or 3")
        new["power"] = d["power"]
    if "sandbox" in d:
        if d["sandbox"] not in ("on", "bare"): raise ValueError("the sandbox is on or bare")
        if d["sandbox"] == "bare" and len(d) > 1: raise ValueError("turn the sandbox off on its own")   # it can be refused, like scripts below
        new["sandbox"] = d["sandbox"]
    if "model" in d:
        if d["model"] not in AGENT_MODELS: raise ValueError("the model is " + ", ".join(AGENT_MODELS))
        new["model"] = d["model"]
    if "scripts" in d:
        if d["scripts"] not in ("owner", "models"): raise ValueError("scripts are the owner's or the models' to allow")
        if len(d) > 1: raise ValueError("change who allows scripts on its own")   # it can be refused, and nothing else may be half saved then
        if d["scripts"] == "models": return let_models()
        new["scripts"] = "owner"
    if "setup_done" in d:
        if type(d["setup_done"]) is not bool: raise ValueError("setup_done is true or false")
        new["setup_done"] = d["setup_done"]
    if "setup_checkin" in d:   # the setup check-in (projects/hive-app/SETUP-STARTED.md): step 1's switch turns it off
        if type(d["setup_checkin"]) is not bool: raise ValueError("setup_checkin is true or false")
        new["setup_checkin"] = d["setup_checkin"]
    seen = d.get("setup_seen")
    if "setup_seen" in d and seen not in SETUP_STEPS: raise ValueError("setup_seen is one of " + ", ".join(SETUP_STEPS))
    share = d.get("share")
    if "share" in d and (not isinstance(share, dict) or not share or any(k not in SHARE_KEYS or type(v) is not bool for k, v in share.items())):
        raise ValueError("share is failures, usage, everything and github, each on or off")
    if not new and not share and not seen: raise ValueError("nothing to change")
    with going_bare(settings_raw()) if new.get("sandbox") == "bare" else contextlib.nullcontext() as did, _settings_lock:
        cur = settings_raw()
        if cur is None: raise ValueError("this Hive has no settings file, so there's nothing to change")
        was = settings_norm(cur)["share"]
        told = (new.get("setup_checkin", cur.get("setup_checkin")) is True)   # absent means off: nothing of this kind is kept or sent
        old_seen = cur.get("setup_seen") if cur.get("setup_seen") in SETUP_STEPS else None
        if seen and told and old_seen and SETUP_STEPS.index(seen) < SETUP_STEPS.index(old_seen): raise ValueError("setup_seen only moves forward")
        seen = seen if told and seen != old_seen else None
        if seen: new["setup_seen"] = seen
        if share: new["share"] = {**was, **share}
        cur.update(new)
        write_text_private(SETTINGS, json.dumps(cur, indent=1) + "\n")
    if did and ended is not None: ended.update(did)
    SETUP.t = SHARE_TEXT.t = GITHUB.t = 0
    if share and any(share.get(k) and not was.get(k) for k in ("failures", "usage", "github")): report_now()
    if d.get("setup_done") is True and settings_norm(cur)["share"].get("failures"): report_now()  # the first check-in: nothing goes before setup is passed
    elif seen or (d.get("setup_done") is True and told): report_now()   # how far setup got goes whatever the share setting: report.py send_setup()
    if "setup_done" in d: sync_accounts()  # a Codex login made in a terminal counts too: nothing else would tell the starter
    return settings_page()


# B32 (projects/friction/REGISTER.md): Settings › Model from the owner's own outside sign-in too. /api/settings stays LOCAL_ONLY (power, sandbox,
# share); this route changes only the model a new agent starts on, by the warden's ruling (post 11250015705e, thread b32-default-model).
SETTINGS_LOG = STATE / "settings-log.jsonl"   # one line per change made here: {at, by, key, was, now}


def default_model_view():
    """What Settings › Model shows: the model, the choices, and where the choice is kept (settings.json where there is one, else config.json)."""
    return {"model": default_model(), "models": list(AGENT_MODELS), "saved_in": "settings.json" if SETTINGS.is_file() else "core/config.json"}


def set_default_model(model, by):
    """The model a new agent nobody asked a model for starts on: settings.json "model" on a Hive with that file (the starter's
    default_model), else core/config.json "spawn_model" (its spawn_model). Only a name from config.json "models": it ends up on a command line."""
    if not isinstance(model, str) or model not in AGENT_MODELS: raise ValueError("the model is " + ", ".join(AGENT_MODELS))
    if SETTINGS.is_file():
        with _settings_lock:
            cur = settings_raw()
            if cur is None: raise ValueError("settings.json can't be read")
            was = cur.get("model"); cur["model"] = model
            write_text_private(SETTINGS, json.dumps(cur, indent=1) + "\n")
        key = "settings.json model"
    else:
        with _cfg_lock:
            c = jload(HOME / "core" / "config.json")
            if not isinstance(c, dict): raise ValueError("core/config.json can't be read")
            was = c.get("spawn_model"); c["spawn_model"] = model
            t = HOME / "core" / f".config.json.{os.getpid()}.{threading.get_ident()}"
            t.write_text(json.dumps(c, indent=2) + "\n"); t.replace(HOME / "core" / "config.json")
        key = "config.json spawn_model"
    try:
        SETTINGS_LOG.parent.mkdir(parents=True, exist_ok=True)
        with open(SETTINGS_LOG, "a") as f: f.write(json.dumps({"at": now_iso(), "by": by or "local", "key": key, "was": was, "now": model}) + "\n")
    except OSError: pass
    return default_model_view()


# ---------- the person's own CLAUDE.md and MCP servers: shown at setup, copied only on a tick ----------
USER_INSTR = HOME / "user-instructions.md"  # the starter adds its text to every agent's instructions
MCP_COPY = HOME / "mcp.json"  # the ticked MCP servers; the starter passes it to claude with --mcp-config
def _person_home():
    try: return Path((HOME / ".hive-account").read_text().strip())  # --this-account installs: the Hive's home is a folder, the person's is this
    except (OSError, ValueError): return HOME


def import_view():
    """What the person has that agents don't: their ~/.claude/CLAUDE.md (offered) and the names of their MCP servers (shown; copying them isn't built)."""
    ph = _person_home()
    try: txt = (ph / ".claude" / "CLAUDE.md").read_text(errors="replace")
    except OSError: txt = ""
    mcp = sorted(_person_mcp(ph))
    try: got = sorted(json.loads(MCP_COPY.read_text()).get("mcpServers") or {})
    except (OSError, ValueError, AttributeError): got = []
    got = [n for n in got if n in mcp and n not in _mcp_urls() and n not in _mcp_own()]   # the ticks are the person's own servers: the page sends this list back
    have = _person_mcp(ph)  # names of the env/headers keys only, never their values: ticking copies those values into mcp.json in clear
    secrets_ = {n: sorted(str(k) for key in ("env", "headers") if isinstance(have[n], dict) and isinstance(have[n].get(key), dict) for k in have[n][key]) for n in mcp}
    return {"claude_md": {"found": bool(txt.strip()), "chars": len(txt), "preview": txt.strip()[:400], "copied": USER_INSTR.is_file()}, "mcp": mcp, "mcp_copied": got,
            "mcp_secrets": {n: ks for n, ks in secrets_.items() if ks}}


def _person_mcp(ph):
    try: m = json.loads((ph / ".claude.json").read_text()).get("mcpServers") or {}
    except (OSError, ValueError, AttributeError): return {}
    return m if isinstance(m, dict) else {}


def do_import(d):
    """POST /api/import {"claude_md": true} and/or {"mcp": [names]}: copies the person's CLAUDE.md into the Hive's agents' instructions. {"claude_md": false} removes the copy. Nothing without that key."""
    if "mcp" in d:  # {"mcp": ["name", ...]}: exactly these servers are copied to the Hive's mcp.json; [] removes it
        names = d["mcp"]
        if not isinstance(names, list) or not all(isinstance(n, str) for n in names): raise ValueError("mcp is a list of server names")
        have = _person_mcp(_person_home())
        bad = [n for n in names if n not in have]
        if bad: raise ValueError("no such MCP server: " + ", ".join(bad))
        clash = [n for n in names if n in _mcp_urls()]
        if clash: raise ValueError("a connector added by address already has this name: " + ", ".join(clash))
        clash = [n for n in names if n in _mcp_own()]
        if clash: raise ValueError("a tool made here already has this name: " + ", ".join(clash))
        _write_mcp({n: have[n] for n in names})   # the connectors added by address and the Hive's own tools stay
        if "claude_md" not in d: return import_view()
    if type(d.get("claude_md")) is not bool: raise ValueError("claude_md is true or false")
    if d["claude_md"]:
        try: txt = (_person_home() / ".claude" / "CLAUDE.md").read_text(errors="replace")
        except OSError: raise ValueError("there's no CLAUDE.md to copy")
        if not txt.strip(): raise ValueError("there's no CLAUDE.md to copy")
        write_text_private(USER_INSTR, txt)
    else:
        USER_INSTR.unlink(missing_ok=True)
    return import_view()


# ---------- connectors added by address (E120a): a remote MCP server by its URL, as Claude's custom connectors ----------
# The list lives in mcp-urls.json (name -> url, and a token if one was given); mcp.json, which the starter passes with --mcp-config,
# is always the person's ticked imports plus these. A token is written into mcp.json as a header (agents need it) and never shown back.
MCP_URLS = HOME / "mcp-urls.json"
MCP_URL_MAX = 20
MCP_LOOPBACK = {"127.0.0.1", "localhost", "::1"}
def _mcp_urls():
    try: v = json.loads(MCP_URLS.read_text())
    except (OSError, ValueError): return {}
    return {n: s for n, s in v.items() if isinstance(s, dict) and isinstance(s.get("url"), str)} if isinstance(v, dict) else {}


def _mcp_entry(s):
    e = {"type": "http", "url": s["url"]}
    if s.get("token"): e["headers"] = {"Authorization": "Bearer " + s["token"]}
    return e


def _mcp_current():
    try: cur = json.loads(MCP_COPY.read_text()).get("mcpServers") or {}
    except (OSError, ValueError, AttributeError): return {}
    return cur if isinstance(cur, dict) else {}


def _mcp_own():
    """The Hive's own tools in mcp.json, written by `hive mcp connect` (core/mcptool.py own()): their server is under ~/mcp-tools."""
    root = str(HOME / "mcp-tools") + os.sep
    return {n: v for n, v in _mcp_current().items() if isinstance(v, dict) and isinstance(v.get("args"), list) and v["args"] and str(v["args"][-1]).startswith(root)}


def _write_mcp(imports=None, urls=None):
    """mcp.json = the ticked imports (None: those already in it) + the Hive's own tools + the connectors added by address. Nothing left: no file."""
    urls = _mcp_urls() if urls is None else urls
    own = _mcp_own()
    if imports is None: imports = {n: v for n, v in _mcp_current().items() if n not in urls and n not in _mcp_urls()}
    servers = {**imports, **own, **{n: _mcp_entry(s) for n, s in urls.items()}}
    if servers: write_text_private(MCP_COPY, json.dumps({"mcpServers": servers}, indent=1))
    else: MCP_COPY.unlink(missing_ok=True)


def mcp_url_view():
    def signed(s):
        o = s.get("oauth")
        if not o: return ""
        return "lapsed" if o.get("lapsed") or (o.get("expires") and o["expires"] < time.time() and not o.get("refresh")) else "in"
    urls = _mcp_urls(); have = {s["url"] for s in urls.values()}
    opn = {k["url"] for k in mcp_known() if not k["signin"]}   # a listed server known to need no sign-in shows no Sign in button
    return {"servers": [{"name": n, "url": s["url"], "token": bool(s.get("token")) and not s.get("oauth"), "signed": signed(s), "open": s["url"] in opn, "client": bool(s.get("client"))} for n, s in sorted(urls.items())], "max": MCP_URL_MAX,
            "known": [{**k, "added": k["url"] in have} for k in mcp_known()]}


# E132: a short list of official remote servers (mcp-known.json), so connecting one is pick it, then Sign in. Picking one is Add by address
# with the list's own name and address: the browser sends only the id, never an address the list didn't hold.
MCP_KNOWN = Path(__file__).resolve().parent / "mcp-known.json"
def mcp_known():
    v = jload(MCP_KNOWN, {}) or {}
    out = []
    for k in v.get("servers", []) if isinstance(v, dict) else []:
        if not isinstance(k, dict) or not all(isinstance(k.get(f), str) for f in ("id", "label", "url", "line")): continue
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,39}", k["id"]) or not k["url"].startswith("https://"): continue   # a bad edit there is dropped
        e = {f: k[f] for f in ("id", "label", "url", "line")} | {"signin": bool(k.get("signin"))}
        g = k.get("guide")   # E137: how to register an app by hand, for a server that doesn't register clients itself (E134, E135)
        if isinstance(g, dict) and isinstance(g.get("where"), str) and g["where"].startswith("https://") and isinstance(g.get("steps"), list) \
                and 0 < len(g["steps"]) <= 6 and all(isinstance(x, str) and x for x in g["steps"]):
            e["guide"] = {"where": g["where"], "steps": list(g["steps"])}
        sc = k.get("scope")   # E138: the scopes the sign-in asks for, narrower than all the server lists (from the maker's docs)
        if isinstance(sc, str) and 0 < len(sc) <= 2000 and re.fullmatch(r"[\x21-\x7e]+( [\x21-\x7e]+)*", sc): e["scope"] = sc
        out.append(e)
    return out


def _sandboxed():
    """The sandbox module's own rule (core/sandbox.py on()): a settings.json without "sandbox": "bare". No settings.json (Hive): never."""
    v = settings_raw()
    return v is not None and v.get("sandbox", "on") != "bare"


MCP_TRIES = threading.BoundedSemaphore(2)   # each is a tool server of its own, for up to a few minutes


def _mcptool():
    sys.path.insert(0, str(HOME / "core")); import mcptool
    return mcptool


def mcp_try_view(may):
    """GET /api/mcp-try: your own connected tool servers (`hive mcp connect`), for Settings › Connectors to try one. Runs nothing."""
    try:
        m = _mcptool(); tools = m.connected(); boxed = m.boxed_install()
    except Exception as e:   # a Hive from before the command, or an mcp.json that doesn't parse
        return {"tools": [], "may": may, "why": str(e)[:300] if (HOME / "core" / "mcptool.py").exists() else ""}
    if not may: tools = [{"name": t["name"]} for t in tools]   # where its code is: for whoever may run it
    else:
        for t in tools:
            if t.get("from", "").startswith(f"{HOME}/"): t["from"] = "~" + t["from"][len(str(HOME)):]
    return {"tools": tools, "may": may, "sandboxed": boxed}


MCP_RUNS, MCP_RUNS_LOCK = {}, threading.Lock()   # run id -> the Event that stops it; a stop that came before its call waits here, set


def mcp_try_run(rid):
    with MCP_RUNS_LOCK:
        for old in [k for k, e in MCP_RUNS.items() if e.is_set() and k != rid][:-32]: del MCP_RUNS[old]
        return MCP_RUNS.setdefault(rid, threading.Event())


def mcp_try(d):
    """POST /api/mcp-try {"do": "tools", "name"} or {"do": "call", "name", "tool", "args": {}, "run"?}; {"do": "stop", "run"} ends that call.
    mcptool.tryit runs it, in the sandbox where there is one."""
    rid = d.get("run")
    if rid is not None and not (isinstance(rid, str) and re.fullmatch(r"[A-Za-z0-9-]{8,64}", rid)): raise ValueError("that isn't a run")
    if d.get("do") == "stop":
        if not rid: raise ValueError("stop needs the run")
        mcp_try_run(rid).set()
        return {"ok": True}
    do, args = d.get("do"), d.get("args", {})
    if do not in ("tools", "call") or not isinstance(d.get("name"), str): raise ValueError("do: tools or call, with a name")
    if do == "call" and (not isinstance(d.get("tool"), str) or not d["tool"] or not isinstance(args, dict)): raise ValueError("a call needs a tool and an object of arguments")
    try: m = _mcptool()
    except ImportError: raise ValueError("no connected tool has that name")   # a Hive from before the command: nothing was ever connected
    if not MCP_TRIES.acquire(blocking=False): raise ValueError("two tools are being tried already: wait for one to finish")
    try:
        t = time.monotonic()
        stop = mcp_try_run(rid) if rid else None
        if stop and stop.is_set(): res = {"error": "Stopped before it started.", "stopped": True}
        else: res = m.tryit(d["name"], d["tool"] if do == "call" else None, args, **({"stop": stop} if stop else {}))
        return {**res, "seconds": round(time.monotonic() - t, 1)}
    except (m.Bad, OSError) as e: raise ValueError(str(e))
    finally:
        if rid:
            with MCP_RUNS_LOCK: MCP_RUNS.pop(rid, None)
        MCP_TRIES.release()


def mcp_url_check(url):
    """An https address with a host, or plain http on this computer only (a test server, and only with the sandbox off). No user:password inside it."""
    if not isinstance(url, str) or not url.strip(): raise ValueError("paste the server's address")
    url = url.strip()
    if len(url) > 500 or any(c.isspace() for c in url): raise ValueError("that address has spaces in it or is too long")
    try: u = urllib.parse.urlsplit(url); host = (u.hostname or "").lower(); u.port
    except ValueError: raise ValueError("that isn't a web address")
    if not host: raise ValueError("that isn't a web address")
    if u.username or u.password: raise ValueError("leave the sign-in out of the address; paste a token in its own box")
    if host in MCP_LOOPBACK and _sandboxed():   # E128: a boxed agent's network is the proxy's, which can't reach this machine (runs/e125)
        raise ValueError("agents run in the sandbox, which can't reach a server on this computer; use its https address")
    if u.scheme == "https": return url
    if u.scheme == "http" and host in MCP_LOOPBACK: return url
    raise ValueError("the address must start with https:// (plain http only for a server on this computer)")


def mcp_url_do(d):
    """POST /api/mcp-url {"do": "add", "name", "url", "token"?} or {"do": "remove", "name"}. Local only: it gives every agent new tools."""
    what, name = d.get("do"), d.get("name")
    urls = _mcp_urls()
    if what == "remove":
        if name not in urls: raise ValueError("no connector added by address has that name")
        urls.pop(name)
    elif what == "add":
        if d.get("known") is not None:
            k = next((k for k in mcp_known() if k["id"] == d.get("known")), None)
            if k is None: raise ValueError("that server isn't on the list")
            if any(s["url"] == k["url"] for s in urls.values()): raise ValueError("that server is already added")
            name, d = k["id"], {"url": k["url"]}
        if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,39}", name.strip()):
            raise ValueError("give it a short name: letters, digits, - and _ (up to 40)")
        name = name.strip()
        try: cur = json.loads(MCP_COPY.read_text()).get("mcpServers") or {}
        except (OSError, ValueError, AttributeError): cur = {}
        if name in urls or (name in cur) or name in _person_mcp(_person_home()): raise ValueError("a connector with that name is already here")
        if len(urls) >= MCP_URL_MAX: raise ValueError(f"{MCP_URL_MAX} is the most; remove one first")
        url = mcp_url_check(d.get("url"))
        tok = d.get("token") or ""
        if not isinstance(tok, str) or len(tok) > 4000 or any(c in tok for c in "\r\n"): raise ValueError("that token can't be used")
        urls[name] = {"url": url, **({"token": tok.strip()} if tok.strip() else {})}
    elif what == "client":   # E135: an app the person registered by hand at the server's maker, for a server that registers no app itself
        if name not in urls: raise ValueError("no connector added by address has that name")
        cid, sec = d.get("client_id") or "", d.get("client_secret") or ""
        if not isinstance(cid, str) or len(cid.strip()) > 500 or not re.fullmatch(r"[\x21-\x7e]*", cid.strip()): raise ValueError("that client ID can't be used")
        if not isinstance(sec, str) or len(sec.strip()) > 1000 or not re.fullmatch(r"[\x21-\x7e]*", sec.strip()): raise ValueError("that client secret can't be used")
        if cid.strip(): urls[name]["client"] = {"client_id": cid.strip(), **({"client_secret": sec.strip()} if sec.strip() else {})}
        else: urls[name].pop("client", None)
    else: raise ValueError("do: add or remove")
    _write_mcp(urls=urls)   # mcp.json first: if it can't be written, the list doesn't claim a connector agents don't have
    if urls: write_text_private(MCP_URLS, json.dumps(urls, indent=1))
    else: MCP_URLS.unlink(missing_ok=True)
    return mcp_url_view()



# ---------- sign-in for a connector added by address (E129): the MCP authorization flow, run by the dash ----------
# A server that answers 401 names its sign-in (RFC 9728 resource metadata -> RFC 8414 server metadata). The dash registers itself
# (RFC 7591), sends the person to sign in with PKCE, takes the code at /mcp-oauth/callback, and writes the access token into mcp.json as
# the same header a pasted token gets: a sandboxed agent then needs no browser and no callback of its own. It refreshes before expiry.
MCP_OAUTH_PENDING = {}   # state -> one sign-in under way, 10 minutes
_mcp_oauth_lock = threading.Lock()
MCP_OAUTH_PATH = "/mcp-oauth/callback"


def _mcp_http(url, data=None, form=None, headers=None, timeout=15):
    """(status, headers, parsed JSON or None). JSON body for data, urlencoded for form. Never follows a redirect to somewhere else silently."""
    import urllib.request, urllib.error
    hd = {"Accept": "application/json, text/event-stream", "User-Agent": "hive-dash", **(headers or {})}
    body = None
    if data is not None: body = json.dumps(data).encode(); hd["Content-Type"] = "application/json"
    if form is not None: body = urllib.parse.urlencode(form).encode(); hd["Content-Type"] = "application/x-www-form-urlencoded"
    req = urllib.request.Request(url, data=body, headers=hd, method="POST" if body is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r: st, rh, raw = r.status, r.headers, r.read(200_000)
    except urllib.error.HTTPError as e: st, rh, raw = e.code, e.headers, e.read(200_000)
    except (OSError, ValueError) as e: raise ValueError(f"couldn't reach {urllib.parse.urlsplit(url).hostname}: {getattr(e, 'reason', e)}")
    try: v = json.loads(raw)
    except ValueError: v = None
    return st, rh, v


def _mcp_oauth_ok(url, server):
    """An endpoint from a server's metadata: https, or plain http on this computer only when the server itself is one (a test server)."""
    u = urllib.parse.urlsplit(url if isinstance(url, str) else "")
    if u.scheme == "https" and u.hostname: return url
    if u.scheme == "http" and (u.hostname or "") in MCP_LOOPBACK and urllib.parse.urlsplit(server).hostname in MCP_LOOPBACK: return url
    raise ValueError("its sign-in gave an address that isn't https")


def _mcp_discover(server):
    """The server's sign-in: {"authorize", "token", "register"?, "scope"?}. Raises ValueError with words the person can act on."""
    st, rh, _ = _mcp_http(server, data={"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "hive-dash", "version": "1"}}})
    if st >= 400 and st not in (401, 403): raise ValueError(f"the server answered {st}, not a sign-in request")
    www = (rh.get("WWW-Authenticate") or "") if st >= 400 else ""
    m = re.search(r'resource_metadata="([^"]+)"', www); scope = re.search(r'scope="([^"]+)"', www)
    u = urllib.parse.urlsplit(server); origin = f"{u.scheme}://{u.netloc}"; path = u.path.rstrip("/")
    prm = None
    for cand in ([m[1]] if m else []) + [origin + "/.well-known/oauth-protected-resource" + path, origin + "/.well-known/oauth-protected-resource"]:
        _st, _, v = _mcp_http(_mcp_oauth_ok(cand, server))
        if _st == 200 and isinstance(v, dict): prm = v; break
    # E137: Google's Gmail and Drive servers answer initialize without a token and ask only at a tool call (runs/e134/probe.md), so a
    # server that lets initialize through still needs a sign-in when it publishes resource metadata (RFC 9728) naming a sign-in server
    if st < 400 and not (isinstance((prm or {}).get("authorization_servers"), list) and prm["authorization_servers"]):
        raise ValueError("this server doesn't ask for a sign-in: agents can use it as it is")
    issuer = ((prm or {}).get("authorization_servers") or [origin])[0]
    iu = urllib.parse.urlsplit(_mcp_oauth_ok(issuer, server)); io = f"{iu.scheme}://{iu.netloc}"; ip = iu.path.rstrip("/")
    cands = [io + "/.well-known/oauth-authorization-server" + ip, io + "/.well-known/openid-configuration" + ip] + ([io + ip + "/.well-known/openid-configuration"] if ip else [])
    meta = None
    for cand in cands:
        _st, _, v = _mcp_http(cand)
        if _st == 200 and isinstance(v, dict) and v.get("authorization_endpoint") and v.get("token_endpoint"): meta = v; break
    if meta is None:
        if prm is not None: raise ValueError("its sign-in server doesn't describe itself, so this app can't sign in; paste a token instead")
        meta = {"authorization_endpoint": io + "/authorize", "token_endpoint": io + "/token", "registration_endpoint": io + "/register"}   # 2025-03-26 servers
    if "S256" not in (meta.get("code_challenge_methods_supported") or ["S256"]): raise ValueError("its sign-in doesn't offer PKCE, so this app won't use it")
    sc = scope[1] if scope else " ".join(x for x in ((prm or {}).get("scopes_supported") or []) if isinstance(x, str))
    out = {"authorize": _mcp_oauth_ok(meta["authorization_endpoint"], server), "token": _mcp_oauth_ok(meta["token_endpoint"], server), "scope": sc,
           "resource": (prm or {}).get("resource") or server}
    if meta.get("registration_endpoint"): out["register"] = _mcp_oauth_ok(meta["registration_endpoint"], server)
    return out


def _mcp_scope(url, listed):
    """E138: a known server's own narrower scope in place of every scope it lists (Gmail lists full mail access, Slack write scopes).
    Only scopes the server lists are kept when it lists any; an unknown server, or none left, keeps what it listed."""
    k = next((x for x in mcp_known() if x["url"] == url and x.get("scope")), None)
    if not k: return listed
    have = set(listed.split())
    keep = [x for x in k["scope"].split() if not have or x in have]
    return " ".join(keep) if keep else listed


def mcp_oauth_start(name, host):
    """POST /api/mcp-url {"do": "signin", "name"}: {"go": the sign-in page}. host is the dash's own Host, so the callback comes back here."""
    urls = _mcp_urls()
    if name not in urls: raise ValueError("no connector added by address has that name")
    s = urls[name]
    if s.get("token") and not s.get("oauth"): raise ValueError("it has a pasted token; remove it and add it again to sign in instead")
    if not isinstance(host, str) or not re.fullmatch(r"(127\.0\.0\.1|localhost|\[::1\]):\d{1,5}", host): raise ValueError("sign in from this computer's own address")
    redirect = f"http://{host}{MCP_OAUTH_PATH}"
    d = _mcp_discover(s["url"])
    d["scope"] = _mcp_scope(s["url"], d["scope"])
    old = s.get("oauth") or {}
    hand = s.get("client") or {}
    if isinstance(hand.get("client_id"), str) and hand["client_id"]: client = {k: hand[k] for k in ("client_id", "client_secret") if isinstance(hand.get(k), str) and hand[k]}
    elif old.get("client_id") and old.get("redirect") == redirect and old.get("token") == d["token"]: client = {k: old[k] for k in ("client_id", "client_secret") if old.get(k)}
    elif d.get("register"):
        st, _, v = _mcp_http(d["register"], data={"client_name": "Hive", "redirect_uris": [redirect], "grant_types": ["authorization_code", "refresh_token"],
                                                   "response_types": ["code"], "token_endpoint_auth_method": "none"})
        if st not in (200, 201) or not isinstance(v, dict) or not isinstance(v.get("client_id"), str): raise ValueError(f"the server wouldn't register this app ({st}); paste a token instead")
        client = {"client_id": v["client_id"], **({"client_secret": v["client_secret"]} if isinstance(v.get("client_secret"), str) else {})}
    else: return {"need_client": True, "redirect": redirect}   # E135: Settings asks for the client ID of an app the person registers there
    verifier = secrets.token_urlsafe(48); state = secrets.token_urlsafe(32)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    q = {"response_type": "code", "client_id": client["client_id"], "redirect_uri": redirect, "state": state, "code_challenge": challenge,
         "code_challenge_method": "S256", "resource": d["resource"], **({"scope": d["scope"]} if d["scope"] else {})}
    now = time.time()
    with _mcp_oauth_lock:
        for k in [k for k, v in MCP_OAUTH_PENDING.items() if v["until"] < now]: MCP_OAUTH_PENDING.pop(k)
        MCP_OAUTH_PENDING[state] = {"name": name, "url": s["url"], "verifier": verifier, "redirect": redirect, "until": now + 600, **client, **d}
    sep = "&" if "?" in d["authorize"] else "?"
    return {"go": d["authorize"] + sep + urllib.parse.urlencode(q)}


def _mcp_oauth_save(name, url, p, v):
    """A token answer into mcp-urls.json and mcp.json. False if the connector went or changed meanwhile."""
    if not isinstance(v, dict) or not isinstance(v.get("access_token"), str) or not v["access_token"] or any(c in v["access_token"] for c in "\r\n"):
        raise ValueError("the server's answer had no token")
    with _mcp_oauth_lock:
        urls = _mcp_urls()
        if name not in urls or urls[name]["url"] != url: return False
        old = urls[name].get("oauth") or {}
        exp = v.get("expires_in")
        urls[name]["token"] = v["access_token"]
        urls[name]["oauth"] = {"client_id": p["client_id"], **({"client_secret": p["client_secret"]} if p.get("client_secret") else {}), "redirect": p["redirect"],
                               "token": p["token"], "resource": p["resource"], "refresh": v.get("refresh_token") or old.get("refresh") or "",
                               "expires": int(time.time() + exp) if isinstance(exp, (int, float)) and exp > 0 else 0, "at": int(time.time())}
        _write_mcp(urls=urls); write_text_private(MCP_URLS, json.dumps(urls, indent=1))
    mcp_unmark_needs_auth([name])
    return True


def _claude_dirs():
    """The Claude config folders agents run with: each login in config.json, else ~/.claude (and this process's own CLAUDE_CONFIG_DIR)."""
    c = jload(HOME / "core" / "config.json", {}) or {}
    dirs = {str(Path(l).expanduser()) for l in c.get("logins") or [] if isinstance(l, str)} or {str(Path.home() / ".claude")}
    if os.environ.get("CLAUDE_CONFIG_DIR"): dirs.add(os.environ["CLAUDE_CONFIG_DIR"])
    return [Path(d) for d in sorted(dirs)]


def mcp_unmark_needs_auth(names):
    """The claude CLI keeps a server that once answered 401 in <config>/mcp-needs-auth-cache.json and skips it (its log says cached needs-auth),
    even once mcp.json gives it a token: so a signed-in connector is taken out of that list. A running CLI can write its old list back,
    so mcp_oauth_loop repeats this. Returns the files changed."""
    changed = []
    for d in _claude_dirs():
        f = d / "mcp-needs-auth-cache.json"
        try: v = json.loads(f.read_text())
        except (OSError, ValueError): continue
        if not isinstance(v, dict) or not any(n in v for n in names): continue
        for n in names: v.pop(n, None)
        try:
            tmp = f.with_name(f.name + f".{os.getpid()}.tmp"); tmp.write_text(json.dumps(v)); os.replace(tmp, f); changed.append(str(f))
        except OSError: pass
    return changed


def mcp_signed_in():
    """Names of the connectors with a live sign-in token."""
    return [n for n, s in _mcp_urls().items() if s.get("token") and (s.get("oauth") or {}) and not s["oauth"].get("lapsed")
            and not (s["oauth"].get("expires") and s["oauth"]["expires"] < time.time())]


def mcp_oauth_callback(q):
    """GET /mcp-oauth/callback?code&state. The state, made by a signed local POST and good once for 10 minutes, is the proof: the dash's
    SameSite=Strict cookie isn't sent on the way back from another site. Returns the words for the page."""
    state = (q.get("state") or [""])[0]
    with _mcp_oauth_lock: p = MCP_OAUTH_PENDING.pop(state, None) if state else None
    if not p or p["until"] < time.time(): return False, "That sign-in link is old or was already used. Start the sign-in again from Settings."
    if q.get("error"): return False, f"The server said no: {(q.get('error_description') or q['error'])[0][:200]}"
    code = (q.get("code") or [""])[0]
    if not code: return False, "The server sent no code back."
    form = {"grant_type": "authorization_code", "code": code, "redirect_uri": p["redirect"], "client_id": p["client_id"], "code_verifier": p["verifier"], "resource": p["resource"]}
    if p.get("client_secret"): form["client_secret"] = p["client_secret"]
    try:
        st, _, v = _mcp_http(p["token"], form=form)
        if st != 200: return False, f"The server wouldn't give a token ({st})."
        if not _mcp_oauth_save(p["name"], p["url"], p, v): return False, "That connector was removed or changed while you signed in."
    except ValueError as e: return False, str(e)
    return True, f"Signed in to {p['name']}. Agents can use it from their next run."


def mcp_oauth_refresh(margin=900):
    """Every connector whose sign-in ends within margin seconds and has a refresh token gets a new one. Returns the names refreshed."""
    done = []
    for name, s in _mcp_urls().items():
        o = s.get("oauth") or {}
        if not o.get("refresh") or not o.get("expires") or o["expires"] > time.time() + margin: continue
        form = {"grant_type": "refresh_token", "refresh_token": o["refresh"], "client_id": o["client_id"], "resource": o.get("resource") or s["url"]}
        if o.get("client_secret"): form["client_secret"] = o["client_secret"]
        try:
            st, _, v = _mcp_http(o["token"], form=form)
            if st == 200 and _mcp_oauth_save(name, s["url"], o, v): done.append(name)
            elif st in (400, 401):   # the refresh token is dead: the row says to sign in again
                with _mcp_oauth_lock:
                    urls = _mcp_urls()
                    if name in urls: urls[name].setdefault("oauth", {})["refresh"] = ""; urls[name]["oauth"]["expires"] = 0; urls[name]["oauth"]["lapsed"] = True; write_text_private(MCP_URLS, json.dumps(urls, indent=1))
        except (ValueError, KeyError): pass
    return done


def mcp_oauth_loop():
    n = 0
    while True:
        try:
            if n % 5 == 0: mcp_oauth_refresh()
            mcp_unmark_needs_auth(mcp_signed_in())
        except Exception: pass
        n += 1; time.sleep(60)


def sandbox_state():
    """The sandbox's own answer, from its check. Anything but a clear answer is `unknown`: the app then claims no limit."""
    try:
        r = subprocess.run([str(HIVE_BIN), "sandbox", "check", "--json"], env=child_env(), capture_output=True, text=True, timeout=20)
        v = json.loads(r.stdout)
        if r.returncode == 0 and isinstance(v, dict) and type(v.get("works")) is bool:
            return {"state": "works" if v["works"] else "broken", "why": str(v.get("why") or ""), "fix": str(v.get("fix") or "")}
    except (OSError, ValueError, subprocess.SubprocessError): pass
    return {"state": "unknown", "why": "", "fix": ""}


SANDBOX = Cached(sandbox_state, 60)


def share_text():
    """The report module's own words for the question, so this page can't say something it doesn't do. None: not installed."""
    f = HOME / "modules" / "report" / "report.py"
    if not f.is_file(): return None
    try:
        r = subprocess.run([sys.executable, "-I", str(f), "question"], env=child_env(), capture_output=True, text=True, timeout=10)
        return r.stdout.strip() if r.returncode == 0 and r.stdout.strip() else None
    except (OSError, subprocess.SubprocessError): return None


SHARE_TEXT = Cached(share_text, 30)


def report_cmd(*args, timeout=30):
    """report.py's answer to a Settings question or press, as (returncode, stdout). None: the module isn't installed."""
    f = HOME / "modules" / "report" / "report.py"
    if not f.is_file(): return None
    try: r = subprocess.run([sys.executable, "-I", str(f), *args], env=child_env(), capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.SubprocessError): return None
    return r.returncode, r.stdout.strip()


def github_view():
    """Settings' GitHub part: whether gh is there and signed in, and every fix an agent drafted, exactly as it would go. None: the report module can't say."""
    r = report_cmd("github")
    try: v = json.loads(r[1]) if r and r[0] == 0 else None
    except ValueError: v = None
    return v if isinstance(v, dict) else None


GITHUB = Cached(github_view, 30)


def draft_do(d):
    """Settings' Send or Discard on one drafted fix. Only this press approves a draft; the reporter's timer sends it later, outside the sandbox."""
    did, do = d.get("id"), d.get("do")
    if not isinstance(did, str) or not re.fullmatch(r"[0-9]{6}-[0-9]{6}-[0-9a-f]{6}", did): raise ValueError("no such draft")
    if do not in ("send", "discard"): raise ValueError("do is send or discard")
    if do == "send" and not (settings_brief() or {}).get("share", {}).get("github"): raise ValueError("turn on GitHub issues first")
    r = report_cmd("approve" if do == "send" else "discard", did)
    if not r or r[0] or not r[1].startswith("approved" if do == "send" else "discarded"): raise ValueError((r and short(r[1], 300)) or "couldn't do that")
    GITHUB.t = 0
    if do == "send": report_now()
    return {"said": r[1], **settings_page()}


def has_root():
    """The starter holds outside models on an account with passwordless sudo; the app has to say so."""
    try: return subprocess.run(["sudo", "-n", "-l", "true"], env=child_env(), capture_output=True, timeout=5).returncode == 0
    except (OSError, subprocess.SubprocessError): return False


ROOT = Cached(has_root, 300)
ANSI = re.compile(r"\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b\[[0-9;?]*[ -/]*[@-~]")
CODEX_CODE = re.compile(r"\b[A-Z0-9]{4}-[A-Z0-9]{4,}\b")
CODEX_LINK = re.compile(r"https://auth\.openai\.com/\S+")


def codex_env(home=None): return {**child_env(), "CODEX_HOME": str(home or HOME / ".codex"), "BROWSER": "true"}


def codex_homes():
    """Every Codex login of this account, as (provider name, folder): ~/.codex, then ~/.codex-2, ~/.codex-3 that Settings added.
    The starter treats codex, codex-2, ... as one family and moves a run to the next one with room."""
    more = sorted((int(p.name[7:]), p) for p in HOME.glob(".codex-*") if p.name[7:].isdigit() and int(p.name[7:]) >= 2 and p.is_dir())
    return [("codex", HOME / ".codex")] + [(f"codex-{n}", p) for n, p in more]


def codex_signed_in(home=None):
    home = Path(home or HOME / ".codex")
    if not shutil.which("codex") or not home.is_dir(): return False
    try: return subprocess.run(["codex", "login", "status"], env=codex_env(home), capture_output=True, timeout=10, stdin=subprocess.DEVNULL).returncode == 0
    except (OSError, subprocess.SubprocessError): return False


class CodexIn:
    """Whether each Codex folder is signed in, asked at most every 20 s per folder. clear() is how a change asks for the truth."""
    def __init__(self): self.lock, self.seen = threading.Lock(), {}

    def get(self, home=None):
        home = str(home or HOME / ".codex")
        with self.lock: v = self.seen.get(home)
        if v and time.time() - v[0] < 20: return v[1]
        r = codex_signed_in(home)
        with self.lock: self.seen[home] = (time.time(), r)
        return r

    def clear(self):
        with self.lock: self.seen.clear()


CODEX_IN = CodexIn()


def codex_logins():
    return [{"name": n, "signed_in": CODEX_IN.get(p), "extra": n != "codex"} for n, p in codex_homes()]


def config_providers():
    c = jload(HOME / "core" / "config.json", {})
    p = c.get("providers") if isinstance(c, dict) else None
    return p if isinstance(p, dict) else {}


class CodexSignIn:
    """`codex login --device-auth`: Codex prints a link and a one-time code, the person enters it in their own browser. One at a time,
    into one folder: ~/.codex, or a new ~/.codex-N for "Add another Codex login"."""
    def __init__(self): self.lock, self.proc, self.watcher, self.st = threading.Lock(), None, None, {"state": "idle"}

    def view(self):
        with self.lock: st = dict(self.st)
        return {**st, "installed": bool(shutil.which("codex")), "signed_in": CODEX_IN.get(), "logins": codex_logins()}

    def start(self, login=None, add=False):
        if not shutil.which("codex"): raise ValueError("Codex isn't installed for this account")
        with self.lock:
            if self.proc and self.proc.poll() is None: raise ValueError("a Codex sign-in is already running")
            homes = dict(codex_homes())
            if add:
                taken = {n for n, v in config_providers().items() if hand_made(n, v)}
                n = next(n for n in range(2, 100) if f"codex-{n}" not in taken and not (HOME / f".codex-{n}").exists())
                login, home = f"codex-{n}", HOME / f".codex-{n}"
            else:
                login = login or "codex"
                if login not in homes: raise ValueError("there's no such Codex login")
                home = homes[login]
            home.mkdir(mode=0o700, exist_ok=True)
            apart = None
            if (home / "auth.json").exists():   # Codex deletes the old sign-in the moment a new one starts: it works in a folder of its own, and watch() moves the new one in
                apart = home / ".signin"; shutil.rmtree(apart, ignore_errors=True); apart.mkdir(mode=0o700)
                if (home / "config.toml").is_file(): shutil.copy(home / "config.toml", apart)   # it can say which workspace may sign in
            self.proc = subprocess.Popen(["codex", "login", "--device-auth"], env=codex_env(apart or home), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                         stderr=subprocess.STDOUT, text=True, errors="replace", start_new_session=True)
            self.st = {"state": "starting", "login": login}
            self.watcher = threading.Thread(target=self.watch, args=(self.proc, home, apart), daemon=True); self.watcher.start()
            t = threading.Timer(960, self.stop, args=(self.proc,)); t.daemon = True; t.start()  # the code lasts 15 minutes
        return self.view()

    def watch(self, proc, home, apart):
        for line in proc.stdout:
            text = ANSI.sub("", line)
            with self.lock:
                if self.proc is not proc: continue
                link, code = CODEX_LINK.search(text), CODEX_CODE.search(text)
                if link: self.st["url"] = link[0]
                if code and "code" not in self.st: self.st["code"] = code[0]
                if self.st.get("url") and self.st.get("code"): self.st["state"] = "waiting"
        rc = proc.wait()
        CODEX_IN.clear()
        with self.lock:
            if self.proc is not proc: return
            login, ok = self.st.get("login"), rc == 0 and self.st.get("state") != "cancelled"
            if apart:
                if ok:
                    try: (apart / "auth.json").replace(home / "auth.json")
                    except OSError: ok = False
                shutil.rmtree(apart, ignore_errors=True)
            gone = not ok and self.clear_away(login)
            if self.st.get("state") != "cancelled":
                self.st = {"state": "done", "login": login} if ok else {"state": "failed", "login": login, "error": "Codex's sign-in ended before it finished. Try again."}
        CODEX_IN.clear()
        if ok or (gone and login in config_providers()): sync_accounts()

    LEFT = {"log", "log/codex-login.log", "auth.lock", "auth.json.lock"}   # what codex 0.180 itself leaves when nobody signed in

    def clear_away(self, login):
        """After a sign-in that came to nothing: an added login's folder goes if it is empty, and is put aside, as in remove(), if it holds only LEFT. Never ~/.codex. True if it went."""
        home = HOME / f".{login}"
        if login == "codex" or home.is_symlink(): return False
        try:
            has = {p.relative_to(home).as_posix() for p in home.rglob("*")}
            if not has: home.rmdir()
            elif has <= self.LEFT:
                aside = STATE / "removed"; aside.mkdir(parents=True, exist_ok=True); aside.chmod(0o700)
                home.rename(aside / f"{login}-{time.time_ns()}")
        except OSError: pass
        return not home.exists()

    def stop(self, proc):
        if proc.poll() is None:
            try: os.killpg(proc.pid, signal.SIGTERM)
            except OSError: pass

    def cancel(self):
        with self.lock:
            proc, watcher = self.proc, self.watcher
            if proc and proc.poll() is None: self.st = {**self.st, "state": "cancelled"}
        if proc: self.stop(proc); watcher.join(3)   # so the answer no longer lists the folder watch() takes away
        return self.view()

    def remove(self, login):
        """Sign an added Codex login out and put its folder aside (its sessions with it), never ~/.codex. Runs on it start again elsewhere."""
        homes = dict(codex_homes())
        if login == "codex" or login not in homes: raise ValueError("only a Codex login added here can be removed")
        with self.lock:
            if self.proc and self.proc.poll() is None and self.st.get("login") == login: raise ValueError("cancel its sign-in first")
        home = homes[login]
        if shutil.which("codex"):
            try: subprocess.run(["codex", "logout"], env=codex_env(home), capture_output=True, timeout=15, stdin=subprocess.DEVNULL)
            except (OSError, subprocess.SubprocessError): pass
        aside = STATE / "removed"; aside.mkdir(parents=True, exist_ok=True); aside.chmod(0o700)
        home.rename(aside / f"{login}-{int(time.time())}")
        CODEX_IN.clear()
        with self.lock:
            if self.st.get("login") == login: self.st = {"state": "idle"}
        sync_accounts()
        return self.view()


CODEX = CodexSignIn()


# ---- Buying (modules/buy; Settings > Buying). Signing the Hive in to Stripe Link, the delivery details, the buys list.
# Warden 112409231096: only the person's own signed-in app starts the sign-in (outside or tailnet, full: the Handler checks), the phrase and
# link live in memory here and go only to that page, the session token stays in link-cli's own file (only booleans are kept), and nothing
# here approves a buy: Link's app on the person's phone is the only go.
BUY_PY = HOME / "modules" / "buy" / "buy.py"
LINK_CLI = HOME / ".local" / "bin" / "link-cli"


# Orders (the Orders page): one card per order, from `hive order view --json`. Read only: no route changes a card, and nothing here pays.
ORDER_PY = HOME / "modules" / "buy" / "order.py"


def _shops():
    spec = importlib.util.spec_from_file_location("h2_shops", Path(__file__).resolve().with_name("shops.py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m
def orders_installed(): return ORDER_PY.is_file() and not ORDER_PY.is_symlink()


# A module's own page in the app (dash rethink, thread 11281131e5a7): its module.json says
#   "provides": {"pages": [{"label": "Mail", "href": "#mail", "can": "files", "order": 10}]}
# and look A's More menu lists it under Modules while the module is installed, to a sign-in with that right. Nothing in the dash names it.
# href is an app page ("#mail") or a same-site path ("/call/"); can is one right from the sign-in's list, or none.
PAGE_HREF = re.compile(r"#[a-z][a-z0-9_/-]{0,40}|/[a-z][a-z0-9_-]{0,30}/")
_pages_c = {"k": None, "v": []}


def module_pages():
    """[{label, href, can, order, module}] from every installed module's provides.pages, sorted by order; read again when a module.json changes."""
    fs = [f for f in sorted((HOME / "modules").glob("*/module.json")) if not f.parent.name.startswith(("_", "."))]
    try: key = tuple((str(f), f.stat().st_mtime_ns) for f in fs)
    except OSError: key = None
    if key is not None and key == _pages_c["k"]: return _pages_c["v"]
    out = []
    for f in fs:
        for p in ((((jload(f, {}) or {}).get("provides") or {}).get("pages")) or [])[:4]:
            if not isinstance(p, dict): continue
            label, href, need, order = p.get("label"), p.get("href"), p.get("can"), p.get("order", 100)
            if not (isinstance(label, str) and 0 < len(label.strip()) <= 24 and isinstance(href, str) and PAGE_HREF.fullmatch(href)): continue
            if need is not None and not (isinstance(need, str) and re.fullmatch(r"[a-z]{1,20}", need)): continue
            out.append({"label": label.strip(), "href": href, "can": need, "order": order if isinstance(order, (int, float)) and not isinstance(order, bool) else 100, "module": f.parent.name})
    out.sort(key=lambda x: (x["order"], x["label"].lower()))
    _pages_c.update(k=key, v=out)
    return out


def orders_view():
    if not orders_installed(): return {"installed": False}
    try:
        r = subprocess.run([sys.executable, "-I", str(ORDER_PY), "view", "--json"], capture_output=True, text=True, timeout=20, stdin=subprocess.DEVNULL, env=buy_env())
        v = json.loads(r.stdout) if r.returncode == 0 else None
        if not isinstance(v, dict): return {"installed": True, "error": (r.stderr or r.stdout).strip()[-300:] or "order.py view failed"}
    except (OSError, subprocess.SubprocessError, ValueError) as e: return {"installed": True, "error": str(e)[:300]}
    return {**v, "installed": True}


def order_files(v):
    """The 3D files a card's words name, such as the case's base.stl, as the newest attachment of that name in the order's own conversation: the
    card then hands them over beside the shop's button (goal-to-board G10fn). The words are the card's own and those of a packed board order in
    the same conversation that names this card. Only a file an agent attached, still there, under the address /files/ already serves. A packed order gets them
    only where its owner orders by hand (the cart can't be filled or isn't set up) and its board is as it was: else the cart takes the files (G10fy)."""
    hand = bool({"why", "setup"} & {k for k, x in (v.get("cart") or {}).items() if x}); INDEX.refresh(); every = [o for o in v.get("orders") or [] if isinstance(o, dict)]
    for o in every:
        have = {} if o.get("over") or (o.get("cart") and (not hand or o["cart"].get("old"))) else INDEX.models.get(o.get("thread")) or {}
        if not have: continue
        apart = [x for b in every if b.get("thread") == o["thread"] and not b.get("over") for x in ((b.get("cart") or {}).get("options") or {}).get("apart") or [] if isinstance(x, dict) and x.get("order") == o.get("id")]
        words = "\n".join(map(str, [*(o.get("items") or []), o.get("why") or "", o.get("note") or "", *(x.get("how") or "" for x in apart)])); got = []
        for name, folder in list(have.items()):
            at = re.search(r"(?<![\w.-])" + re.escape(name) + r"(?![\w-])", words, re.I); f = HOME_FILES / folder / name
            if at and re.fullmatch(r"[0-9a-f]{12}", folder) and f.is_file() and not f.is_symlink(): got.append((at.start(), {"name": name, "url": f"/files/{folder}/{name}"}))
        if got: o["files"] = [x for _, x in sorted(got, key=lambda x: x[0])][:10]
    return v


def link_host_ok(url):
    """A sign-in link is only passed on if it is https on link.com or one of its subdomains."""
    try: p = urllib.parse.urlsplit(str(url))
    except ValueError: return False
    h = (p.hostname or "").lower()
    return p.scheme == "https" and not p.username and not p.password and (h == "link.com" or h.endswith(".link.com"))


def buy_env():
    """link-cli and buy.py as the person's own step: no agent name, no door."""
    return {k: v for k, v in os.environ.items() if k not in ("HIVE_NAME", "HIVE_DOOR")}


def link_json(out):
    """link-cli --format json prints one object, or a list of them when it polls: the last one counts."""
    try: j = json.loads(out)
    except ValueError: return None
    if isinstance(j, list): j = j[-1] if j else None
    return j if isinstance(j, dict) else None


# What /api/pin passes to root's pinner (core dist/hive_pin.py): the step 3 pin link (hive, key, mac) or one of step 4's device ops.
# Each field's shape is checked here; what they mean (signatures, the commitment) is checked by the pinner, never by this relay.
PIN_OPS = {"ask": ("hive", "key", "c", "name"), "list": ("hive",), "challenge": ("hive", "fp", "r"), "reveal": ("hive", "fp", "n"),
           "approve": ("hive", "key", "c", "r", "n", "at", "nonce", "by", "s"), "revoke": ("hive", "fp", "at", "nonce", "by", "s")}
PIN_FIELD = {"hive": r"[a-f0-9]{32}", "key": r"[A-Za-z0-9_-]{87}", "by": r"[A-Za-z0-9_-]{87}", "mac": r"[a-f0-9]{64}", "c": r"[a-f0-9]{64}",
             "fp": r"[a-f0-9]{20}", "r": r"[a-f0-9]{32}", "n": r"[a-f0-9]{32}", "s": r"[A-Za-z0-9_-]{86}", "nonce": r"[A-Za-z0-9_-]{16,64}",
             "at": r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?Z", "name": r"[^\x00-\x1f\x7f]{0,120}"}


def pin_hive_id():
    """This Hive's id from root's pin file (/var/lib/hive-word/<user>/pins.json, dist/install.sh), for the app's {"op": "id"}: a new device
    needs it to ask to be approved. It's no secret and nothing rests on it: an id that isn't this Hive's only makes the two devices' codes differ."""
    try:
        f = Path(os.environ.get("HIVE_WORD_DIR") or "/var/lib/hive-word") / pwd.getpwuid(os.getuid()).pw_name / "pins.json"
        h = json.loads(f.read_text()).get("hive")
        if isinstance(h, str) and re.fullmatch(r"[a-f0-9]{32}", h): return {"ok": True, "hive": h}
    except (OSError, ValueError, KeyError, AttributeError): pass
    return {"ok": False, "why": "this Hive has no id from root yet (it comes with sudo ./install.sh)"}


class LinkSignIn:
    """`link-cli auth login`: Link gives a link and a phrase; the person opens the link, checks the phrase and approves in the Link app.
    login returns at once (it saves a pending device code); `auth status` then finishes it once approved. One at a time, 15 minutes."""
    def __init__(self): self.lock, self.slock, self.st, self.gen, self.signed, self.signed_t, self.buys, self.buys_t = threading.Lock(), threading.Lock(), {"state": "idle"}, 0, None, 0, None, 0

    def installed(self): return BUY_PY.is_file() and not BUY_PY.is_symlink()

    def status(self, fresh=False):
        """Signed in or not (a cached boolean, 30 s). Never keeps the token preview or anything else link-cli says."""
        with self.slock:   # one `auth status` at a time: it may be finishing the exchange and writing link-cli's token file
            if not fresh and self.signed is not None and time.time() - self.signed_t < 30: return self.signed
            return self._status()

    def _status(self):
        if not LINK_CLI.is_file(): self.signed = False
        else:
            try:
                r = subprocess.run([str(LINK_CLI), "auth", "status", "--format", "json"], capture_output=True, text=True, timeout=30, stdin=subprocess.DEVNULL, env=buy_env())
                j = link_json(r.stdout) if r.returncode == 0 else None
                self.signed = bool(j and j.get("authenticated") is True)
            except (OSError, subprocess.SubprocessError, ValueError): self.signed = False
        self.signed_t = time.time()
        return self.signed

    def module_view(self):
        """buy.py view --json: the cap, the masked delivery summary and the buys. Read only (no sweep, no Link call); cached 5 s."""
        if self.buys is not None and time.time() - self.buys_t < 5: return self.buys
        try:
            r = subprocess.run([sys.executable, "-I", str(BUY_PY), "view", "--json"], capture_output=True, text=True, timeout=30, stdin=subprocess.DEVNULL, env=buy_env())
            v = json.loads(r.stdout) if r.returncode == 0 else {"error": (r.stderr or r.stdout).strip()[-300:] or "buy.py view failed"}
        except (OSError, subprocess.SubprocessError, ValueError) as e: v = {"error": str(e)[:300]}
        self.buys, self.buys_t = v, time.time()
        return v

    def view(self, show=False):
        """show: this request is the person's own signed-in app (outside or tailnet, full), so the phrase and link may go to it."""
        if not self.installed(): return {"installed": False, "here": bool(show)}   # here: the factory's sign-in shows without this module
        with self.lock: st = dict(self.st)
        if not show: st.pop("phrase", None); st.pop("url", None)
        return {**self.module_view(), "installed": True, "here": bool(show), "link_cli": LINK_CLI.is_file(), "signed_in": self.status(), "signin": st}

    def start(self):
        if not self.installed(): raise ValueError("the buy module isn't installed (hive module add buy)")
        if not LINK_CLI.is_file(): raise ValueError("link-cli isn't installed for this account (npm install -g @stripe/link-cli)")
        with self.lock:
            if self.st.get("state") in ("starting", "waiting"): raise ValueError("a Link sign-in is already running")
            self.st = {"state": "starting"}; self.gen += 1; gen = self.gen
        if self.status(fresh=True):
            with self.lock: self.st = {"state": "idle"}
            raise ValueError("this Hive is already signed in to Link: sign out first to sign in again")
        try:
            r = subprocess.run([str(LINK_CLI), "auth", "login", "--client-name", "Hive", "--no-financial-insights", "--format", "json"],
                               capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL, env=buy_env())
            j = link_json(r.stdout) if r.returncode == 0 else None
        except (OSError, subprocess.SubprocessError, ValueError): j = None   # ValueError: output that isn't UTF-8
        url, phrase = (j or {}).get("verification_url"), (j or {}).get("phrase")
        with self.lock:   # view() takes self.lock too (a plain Lock): decide here, answer after it's released
            ok = self.gen == gen and isinstance(url, str) and link_host_ok(url) and isinstance(phrase, str) and 0 < len(phrase) < 200
            if ok: self.st = {"state": "waiting", "url": url, "phrase": phrase, "until": int(time.time()) + 900}
            elif self.gen == gen: self.st = {"state": "failed", "error": "Link didn't give a sign-in link on link.com. Try again in a minute."}
        if ok: threading.Thread(target=self.watch, args=(gen,), daemon=True).start()
        return self.view(show=True)

    def watch(self, gen):
        """Asks Link every 5 s whether the person approved, for up to 15 minutes. Keeps only the yes/no."""
        end = time.time() + 900
        while time.time() < end:
            time.sleep(5)
            with self.lock:
                if self.gen != gen or self.st.get("state") != "waiting": return
            if self.status(fresh=True):
                with self.lock:
                    if self.gen == gen: self.st = {"state": "done"}
                return
        with self.lock:
            if self.gen == gen and self.st.get("state") == "waiting": self.st = {"state": "failed", "error": "The sign-in wasn't approved within 15 minutes. Try again."}

    def cancel(self):
        """Stops watching, and drops link-cli's pending code (logout) so a later `auth status` can't finish this sign-in. start() refused
        while signed in, so there is no session to lose."""
        with self.lock:
            self.gen += 1; was = self.st.get("state") == "waiting"
            if self.st.get("state") in ("starting", "waiting"): self.st = {"state": "cancelled"}
        if was and LINK_CLI.is_file():
            try: subprocess.run([str(LINK_CLI), "auth", "logout", "--format", "json"], capture_output=True, text=True, timeout=30, stdin=subprocess.DEVNULL, env=buy_env())
            except (OSError, subprocess.SubprocessError): pass
            self.status(fresh=True)
        return self.view(show=True)

    def signout(self):
        if not LINK_CLI.is_file(): raise ValueError("link-cli isn't installed for this account")
        with self.lock: self.gen += 1; self.st = {"state": "idle"}
        try: subprocess.run([str(LINK_CLI), "auth", "logout", "--format", "json"], capture_output=True, text=True, timeout=30, stdin=subprocess.DEVNULL, env=buy_env())
        except (OSError, subprocess.SubprocessError) as e: raise ValueError(f"link-cli logout didn't run: {e}")
        if self.status(fresh=True): raise ValueError("Link still says this Hive is signed in")
        return self.view(show=True)

    def contact(self, d, clear=False):
        """The delivery details: buy.py contact writes ~/.hive/buy-contact.json (0600) and answers with the masked summary only."""
        if not self.installed(): raise ValueError("the buy module isn't installed (hive module add buy)")
        fields = {k: d[k] for k in ("name", "email", "phone", "line1", "line2", "city", "state", "postal_code", "country") if isinstance(d.get(k), str)} if not clear else {}
        if not clear and d.get("clear_line2") is True: fields["clear_line2"] = True
        try:
            r = subprocess.run([sys.executable, "-I", str(BUY_PY), "contact"] + (["--clear"] if clear else []), input=json.dumps(fields),
                               capture_output=True, text=True, timeout=30, env=buy_env())
        except (OSError, subprocess.SubprocessError) as e: raise ValueError(f"buy.py didn't run: {e}")
        if r.returncode != 0: raise ValueError((r.stderr or r.stdout).strip().splitlines()[-1][:300] if (r.stderr or r.stdout).strip() else "couldn't save the details")
        self.buys = None
        return self.view(show=True)

    def renew(self, bid):
        """The card's Ask Link again: buy.py renew sends Link a fresh prompt for the same cart and total (it approves nothing; the
        Link app stays the only go). Allowed only for an ask whose prompt lapsed unanswered, within 24 h of the first ask."""
        if not self.installed(): raise ValueError("the buy module isn't installed (hive module add buy)")
        if not isinstance(bid, str) or not re.fullmatch(r"lsrq_[A-Za-z0-9]{1,64}", bid): raise ValueError("id: a Link spend request id (lsrq_...)")
        try:
            r = subprocess.run([sys.executable, "-I", str(BUY_PY), "renew", bid], capture_output=True, text=True, timeout=120, env=buy_env())
        except (OSError, subprocess.SubprocessError) as e: raise ValueError(f"buy.py didn't run: {e}")
        if r.returncode != 0: raise ValueError(((r.stderr or r.stdout).strip().splitlines() or ["couldn't ask Link again"])[-1].removeprefix("hive buy: ")[:300])
        self.buys = None
        m = re.match(r"(lsrq_\w+)\s+(\w+)", r.stdout.strip())
        u = re.search(r"^approve: (https://(?:[a-z0-9-]+\.)*link\.com/\S*)$", r.stdout, re.M)   # Link's page for the new prompt: the card opens it
        return {"ok": True, "id": m.group(1) if m else None, "status": m.group(2) if m else None, "approval_url": u.group(1) if u else None}


LINKIN = LinkSignIn()
KEY_DIR = STATE / "keys"
# The kinds of API key Settings takes. Each saved key is its own provider, named by kind (anthropic, openrouter-2, ...), so `--model NAME:MODEL` reaches it.
ACCOUNT_KINDS = {
    "anthropic": {"label": "Anthropic API key", "wrong": "sk-or-", "base_url": "https://api.anthropic.com", "key_env": "api"},
    "openrouter": {"label": "OpenRouter API key", "wrong": "sk-ant-", "base_url": "https://openrouter.ai/api", "key_check": "https://openrouter.ai/api/v1/key", "min_credit": 1},
    "api": {"label": "API key", "own_url": True},  # any other Anthropic-compatible API (z.ai, DeepSeek, a LiteLLM proxy): the person gives its address
}
KEY_KINDS = {k: v["label"] for k, v in ACCOUNT_KINDS.items()}
NAME_RE = re.compile(r"[a-z][a-z0-9]{1,23}(-[0-9]{1,2})?")
RESERVED = {"claude", "codex", "kimi", "free", "new", "all", "opus", "sonnet", "haiku", "fable", "astra", "default", "person", "hives", "warden", "rootwarden", "api"}
MAX_KEY = 2048


def key_meta(name):
    """What a saved key is. A key file with no note beside it was put there by hand (Hive's own), and is the hand-made provider's, not Settings'.
    The two first keys of the old Settings had no note: on a Hive with settings.json, anthropic and openrouter are still those."""
    m = jload(KEY_DIR / (name + ".json"), None)
    if isinstance(m, dict) and m.get("kind") in ACCOUNT_KINDS: return m
    if SETTINGS.is_file() and name in ("anthropic", "openrouter"): return {"kind": name}
    return None


def key_label(name, m):
    k = m["kind"]
    if k == "api": return f"API key for {urlsplit(m.get('base_url', '')).hostname or 'an API'}"
    n = re.fullmatch(r"[a-z0-9]+-([0-9]+)", name)
    return ACCOUNT_KINDS[k]["label"] + (f" {n[1]}" if n else "")


def key_list():
    out = []
    try: files = sorted(KEY_DIR.iterdir())
    except OSError: return out
    for f in files:
        if not NAME_RE.fullmatch(f.name) or not (m := key_meta(f.name)): continue
        try: v, at = f.read_text().strip(), f.stat().st_mtime
        except OSError: continue
        out.append({"name": f.name, "kind": m["kind"], "label": key_label(f.name, m), "base_url": m.get("base_url"),
                    "ends": v[-4:] if len(v) >= 24 else "", "at": at})  # the last four, and only of a long key
    return out


def api_url(u):
    """An Anthropic-compatible API's address: https, or http only on this machine. No user, query or fragment."""
    if not isinstance(u, str) or len(u) > 300: raise ValueError("give the API's address, like https://api.example.com/anthropic")
    s = urlsplit(u.strip().rstrip("/"))
    local = s.hostname in ("127.0.0.1", "localhost", "::1")
    if not s.hostname or s.username or s.password or s.query or s.fragment or not (s.scheme == "https" or (s.scheme == "http" and local)):
        raise ValueError("the address must start with https:// (or http:// on this machine) and have no password or ? part")
    return urlunsplit(s)


def hand_made(n, v):
    """A provider entry the person made by hand, which Settings never changes. On a Hive with settings.json, codex, anthropic and openrouter are Settings' own from before entries were marked."""
    return not (isinstance(v, dict) and (v.get("added") == "settings" or (SETTINGS.is_file() and n in ("codex", "anthropic", "openrouter"))))


def free_name(base):
    taken = {n for n, v in config_providers().items() if hand_made(n, v)} | {n for n, _ in codex_homes()} | RESERVED
    if not NAME_RE.fullmatch(base) or base in RESERVED: base = "api"
    for n in range(1, 100):
        cand = base if n == 1 else f"{base}-{n}"
        if cand not in taken and not (KEY_DIR / cand).exists() and not (KEY_DIR / (cand + ".json")).exists(): return cand
    raise ValueError("too many keys of that kind")


def accounts_answer():
    """What a change to the accounts sends back: the whole Settings page where there is one, else just the accounts."""
    return settings_page() if SETTINGS.is_file() else {"settings": None, "accounts": accounts_view()}


def set_account_key(d):
    """Add, replace or remove an API key. Each key is a file of mode 600 with a note of its kind beside it. Written here, read by
    providers.py, never sent back or put on the board. Errors never hold the value."""
    if not isinstance(d, dict): raise ValueError("send an object")
    have = {k["name"]: k for k in key_list()}
    if d.get("delete") is True:
        name = d.get("name") or d.get("kind")
        if name not in have: raise ValueError("there's no such key")
        (KEY_DIR / name).unlink(); (KEY_DIR / (name + ".json")).unlink(missing_ok=True)
    else:
        value = d.get("value")
        if not isinstance(value, str) or not value.strip(): raise ValueError("the key is empty")
        value = value.strip()
        if not 8 <= len(value) <= MAX_KEY or re.search(r"\s", value): raise ValueError("that doesn't look like an API key: wrong length, or it has spaces in it")
        if d.get("name") is not None:  # Replace: a new value for a key already here, same kind and address
            name = d["name"]
            if name not in have: raise ValueError("there's no such key")
            meta = {"kind": have[name]["kind"], **({"base_url": have[name]["base_url"]} if have[name]["base_url"] else {})}
        else:
            kind = d.get("kind")
            if kind not in ACCOUNT_KINDS: raise ValueError("that isn't a kind of key this app knows")
            meta = {"kind": kind}
            if kind == "api":
                meta["base_url"] = api_url(d.get("base_url"))
                parts = (urlsplit(meta["base_url"]).hostname or "").split(".")
                base = re.sub(r"[^a-z0-9]", "", parts[-2])[:24] if len(parts) > 1 else "api"  # api.deepseek.com is deepseek
                name = free_name(d.get("label") if isinstance(d.get("label"), str) and NAME_RE.fullmatch(d["label"]) else base)
            else: name = free_name(kind)
        wrong = ACCOUNT_KINDS[meta["kind"]].get("wrong")
        if wrong and value.startswith(wrong): raise ValueError(f"that looks like a key from another provider, not an {ACCOUNT_KINDS[meta['kind']]['label']}")
        KEY_DIR.mkdir(parents=True, exist_ok=True); KEY_DIR.chmod(0o700)
        write_text_private(KEY_DIR / name, value + "\n")
        if SETTINGS.is_file() and name in ("anthropic", "openrouter") and meta == {"kind": name}: pass  # the old form, read the same
        else: write_text_private(KEY_DIR / (name + ".json"), json.dumps(meta) + "\n")
    sync_accounts()
    SETUP.t = 0
    return accounts_answer()


def other_account():
    """An account that isn't a Claude login. False on every Hive without settings.json, without asking Codex."""
    return SETTINGS.is_file() and (bool(key_list()) or any(CODEX_IN.get(p) for _, p in codex_homes()))


PROVIDER_IMPL = "~/modules/providers/providers.py"
FALLBACK_MODELS = (("codex", "default"), ("anthropic", "claude-sonnet-5-5"), ("openrouter", "anthropic/claude-haiku-5.5"))  # free before paid; an "api" key has no model we could guess


def home_rel(p): return "~/" + str(Path(p).relative_to(HOME))


def owned_entries():
    """The provider entries the accounts in Settings stand for, by name, in the order they're tried."""
    owned = {}
    for name, home in codex_homes():
        if CODEX_IN.get(home): owned[name] = {"impl": PROVIDER_IMPL, "harness": "codex", "codex_home": home_rel(home), "stop_pct": 95, "kind": "codex"}
    for k in key_list():
        kd = ACCOUNT_KINDS[k["kind"]]
        e = {"impl": PROVIDER_IMPL, "base_url": k["base_url"] or kd["base_url"], "config_dir": f"~/.claude-{k['name']}" if k["name"] in ("anthropic", "openrouter") else f"~/.claude-key-{k['name']}", "key_file": home_rel(KEY_DIR / k["name"]), "kind": k["kind"]}
        e.update({x: kd[x] for x in ("key_env", "key_check", "min_credit") if x in kd})
        owned[k["name"]] = e
    return owned


def sync_accounts():
    """Make core/config.json match the accounts: one provider per account, each marked "added": "settings". With settings.json, they are
    also the fallback, tried in order when no Claude login can take a run, for every post (agents' too, or a Codex-only Hive would never
    start a helper), free before paid, and a Claude login nobody has signed in to is paused while another account exists, or the starter
    would pick it. Without settings.json (Hive, a Hive set up by hand) only the added entries change: hand-made ones and the fallback are
    the person's, and a paid key starts nothing until a post names it."""
    CODEX_IN.clear()
    settings = SETTINGS.is_file()
    owned = owned_entries()
    with _cfg_lock:
        path = HOME / "core" / "config.json"
        c = jload(path) if path.exists() else {}
        if not isinstance(c, dict): return   # there but unreadable: left alone, or only the accounts would be written over it
        old = c.get("providers") if isinstance(c.get("providers"), dict) else {}
        prov = {k: v for k, v in old.items() if hand_made(k, v)}
        added = {}
        for n, e in owned.items():
            if n in prov: continue  # a hand-made entry of that name: left as it is
            was = old.get(n) if isinstance(old.get(n), dict) else {}
            added[n] = {**e, "added": "settings", **{x: was[x] for x in ("paused", "stop_pct") if x in was}}
        prov.update(added)
        new = dict(c)
        if prov: new["providers"] = prov
        else: new.pop("providers", None)
        if settings:
            chain = []
            for kind, model in FALLBACK_MODELS:
                n = next((n for n, e in added.items() if e["kind"] == kind), None)
                if n: chain.append(f"{n}:{model}")
            if chain: new["fallback"] = {"for": ["*"], "chain": chain, "free": []}
            else: new.pop("fallback", None)
        if new != c:
            t = path.parent / f".config.json.{os.getpid()}.{threading.get_ident()}"
            t.write_text(json.dumps(new, indent=2) + "\n"); t.replace(path)
    if not settings: return
    held_f = STATE / "setup_paused.json"
    held = jload(held_f, [])
    held = held if isinstance(held, list) else []
    for l in logins():
        signed = login_ok(l["path"])
        if owned and not signed and l["path"] not in paused_logins():
            try: set_paused(l["name"], True)
            except ValueError as e: sys.stderr.write(f"hive-dash: {l['name']} not paused: {e}\n"); continue   # the next sync does it
            held.append(l["path"]) if l["path"] not in held else None
        elif l["path"] in held and (signed or not owned):
            try: set_paused(l["name"], False)
            except ValueError as e: sys.stderr.write(f"hive-dash: {l['name']} not resumed: {e}\n"); continue
            held.remove(l["path"])
    write_text_private(held_f, json.dumps(held))
    SETUP.t = 0


def accounts_view():
    shown = {n for n, _ in codex_homes()} | {k["name"] for k in key_list()}
    by_hand = [{"name": n, "paused": bool(v.get("paused"))} for n, v in config_providers().items() if n not in shown and hand_made(n, v)]
    told = (jload(STATE / "starter.json", {}) or {}).get("auth_told") or {}   # as setup_state: a login Claude rejected isn't signed in (login_rejected)
    return {"claude": [{"name": l["name"], "signed_in": login_ok(l["path"]) and not login_rejected(l["path"], told), **({"changed": True} if login_changed(l["path"]) else {})} for l in logins()], "codex": CODEX.view(), "keys": key_list(),
            "kinds": [{"kind": k, "label": v["label"], "own_url": bool(v.get("own_url"))} for k, v in ACCOUNT_KINDS.items()],
            "by_hand": by_hand, "root": ROOT.get(), "settings_file": SETTINGS.is_file()}


def settings_page():
    """GET /api/settings: the settings, and the facts the page must state truthfully. Null on a Hive with no file."""
    v = settings_brief()
    if v is None: return {"settings": None}
    raw = settings_raw() or {}   # the setup check-in (projects/hive-app/SETUP-STARTED.md): whether it is on, and the furthest step kept
    checkin = {"on": raw.get("setup_checkin") is True, "seen": raw.get("setup_seen") if raw.get("setup_seen") in SETUP_STEPS else None}
    return {"settings": v, "sandbox_check": SANDBOX.get(), "share_text": SHARE_TEXT.get(), "accounts": accounts_view(), "github": GITHUB.get(), "import": import_view(), "checkin": checkin, "scripts": scripts_view()}


def scripts_view():
    """Who allows scripts outside the sandbox where a factory sign-in has a say in it: {"owner_only": a factory sign-in is possible or kept, so each is
    the owner's; "models": they chose that models allow them}. None where the power level alone decides."""
    m = shoplock()
    if not m: return None
    v = {"owner_only": bool(m.owner_only()), "models": m.models_allow()}
    return v if v["owner_only"] or v["models"] else None



LOGIN_PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in</title>
<style>body{font:15px/1.55 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;max-width:26rem;margin:16vh auto 2rem;padding:0 1.25rem;color-scheme:light dark;background:light-dark(#fafafc,#0d0e10);color:light-dark(#17181c,#eeeff2)}h1{font-size:1.4rem;line-height:1.3;font-weight:600;margin:0 0 .5rem}p{margin:0 0 1.4rem;color:light-dark(#4b4d55,#c3c5cb)}input{width:100%;font:inherit;font-size:16px;padding:.7rem .85rem;box-sizing:border-box;border:1px solid light-dark(#8b8d96,#767983);border-radius:12px;background:light-dark(#fff,#17181b);color:inherit}input:focus-visible,button:focus-visible{outline:2px solid light-dark(#17181c,#eeeff2);outline-offset:2px}button{font:inherit;font-weight:500;margin-top:.8rem;padding:.6rem 1.2rem;border:0;border-radius:999px;background:light-dark(#17181c,#eeeff2);color:light-dark(#fff,#17181c)}code{font-size:.95em}#e{color:light-dark(#b3261e,#ff8a80);margin-top:1rem}label{display:block;font-weight:500;margin-bottom:.35rem}</style></head>
<body><h1>This Hive needs its secret</h1><p>Run <code>hive web</code> on this machine, as the Hive's user, and open the address it prints.</p>
<form id="f"><label for="s">Secret</label><input name="username" autocomplete="username" value="hive" hidden>
<input id="s" name="password" type="password" placeholder="or paste the secret here" autocomplete="current-password" spellcheck="false" required><button id="b" type="submit">Open</button></form><p id="e" role="alert"></p>
<script>"use strict";
const go=async k=>{const r=await fetch("/login",{method:"POST",headers:{"Content-Type":"application/json","X-Hive-Dash":"1"},body:JSON.stringify({secret:k})});
 if(r.ok)location.replace("/");else document.getElementById("e").textContent="That isn't this Hive's secret. Run hive web again for the current address.";};
document.getElementById("f").addEventListener("submit",e=>{e.preventDefault();go(document.getElementById("s").value.trim());});
(async()=>{const k=location.hash.slice(1);if(/^[A-Za-z0-9_-]{32,}$/.test(k)){history.replaceState(null,"","/login");return go(k);}
 // the session cookie is SameSite=Strict, so a link from elsewhere arrives without it: this request has it, if there is one
 // Link's approval pop-up comes back here that way (/?linkback=1, modules/buy): close it, else carry the linkback on to the app
 const lb=new URLSearchParams(location.search).get("linkback")==="1";if(lb)try{window.close()}catch(e){}
 const r=await fetch("/api/app");if(r.ok)location.replace(lb?"/"+location.search:"/");})();
</script></body></html>
"""


def quiet_hangups(srv):
    """A browser that leaves before its answer is sent isn't an error: without this socketserver prints a whole traceback each time."""
    plain = srv.handle_error
    def handle_error(request, client_address):
        if not isinstance(sys.exc_info()[1], (BrokenPipeError, ConnectionResetError)): plain(request, client_address)
    srv.handle_error = handle_error
    return srv


def serve_socket(path, handler):
    """The tunnel's way in when web.json sets outside.socket: a unix socket in a directory only this user can enter. Nobody else
    can connect to it or take its name, which they could do to the TCP port during a restart. Run with restart to pick up a change."""
    import socketserver
    class Srv(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
        daemon_threads = True
        request_queue_size = 256  # the default is 5, and cloudflared's connect doesn't wait: a page's burst of requests past that came back as 502s
        def get_request(self):
            conn, _ = self.socket.accept()
            return conn, ("unix", 0)  # a unix peer has no address; route_of reads this
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True); path.parent.chmod(0o700)
    path.unlink(missing_ok=True)
    old = os.umask(0o177)
    try: return quiet_hangups(Srv(str(path), handler))
    finally: os.umask(old)


TUNNEL_SOCK_DIR = Path("/run/h2cf-sockets")  # root makes it (tmpfiles): this user, group h2cf-tunnel, 2770; the broker routes only to sockets here


def serve_tunnel_socket(path, handler):
    """web.json outside.tunnel_socket: the same way in as outside.socket, in the root-made directory the Cloudflare broker may
    route to (word-shell broker/README-install.md step 5), so its ledger can name the dash's socket. The directory is root's to
    make and shape: this never creates or chmods it, and refuses one that isn't this user's 2770 directory, a link, or a path
    outside it. The socket is 0660 and takes the directory's group (setgid), so the tunnel's group can connect and nobody else."""
    path = Path(path)
    if path.parent != TUNNEL_SOCK_DIR or not re.fullmatch(r"[a-z0-9-]{1,40}\.sock", path.name):
        raise ValueError(f"outside.tunnel_socket must be {TUNNEL_SOCK_DIR}/NAME.sock")
    st = os.lstat(TUNNEL_SOCK_DIR)
    if not stat.S_ISDIR(st.st_mode) or st.st_uid != os.getuid() or stat.S_IMODE(st.st_mode) != 0o2770:
        raise ValueError(f"{TUNNEL_SOCK_DIR} isn't this user's 2770 directory")
    import socketserver
    class Srv(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
        daemon_threads = True
        request_queue_size = 256
        def get_request(self):
            conn, _ = self.socket.accept()
            return conn, ("unix", 0)  # outside, as on outside.socket: route_of reads this
    path.unlink(missing_ok=True)
    old = os.umask(0o117)
    try: return quiet_hangups(Srv(str(path), handler))
    finally: os.umask(old)


def local_get(path, port=None, timeout=10):
    """GET from this user's own dash, for tools on this machine: sends the session cookie when web.json has a secret, and only after
    checking this user holds the port, since another account can bind it while the dash restarts. Returns the response body."""
    import urllib.request
    web = web_cfg() or {}
    port = port or web.get("port") or 8077
    hd = {}
    if web.get("secret"):
        want = "0100007F:%04X" % port
        rows = [ln.split() for ln in Path("/proc/net/tcp").read_text().splitlines()[1:]]
        if not any(f[1] == want and f[3] == "0A" and int(f[7]) == os.getuid() for f in rows):
            raise RuntimeError(f"port {port} isn't held by this user, so the session cookie isn't sent")
        hd["Cookie"] = f"app_session_{port}={session_value(web)}"
    with urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{port}{path}", headers=hd), timeout=timeout) as r:
        return r.read()


def name_self(unit, name):
    """Run as UNIT, the process is called NAME rather than python3. The machine's earlyoom (root's) adds 300 to any process called
    python3, so at 08:47Z 2026-11-25 it SIGTERMed the dash right after the jobs, while a 6.5 GB openroad job ran on. Test servers
    keep python3, so they still go first."""
    try:
        if Path("/proc/self/cgroup").read_text().strip().endswith("/" + unit):
            import ctypes; ctypes.CDLL(None).prctl(15, name.encode(), 0, 0, 0)   # PR_SET_NAME: /proc/self/comm
    except (OSError, AttributeError): pass


def serve(port):
    for k in ("PYTHONMALLOC", "PYTHONSAFEPATH", "PYTHONNOUSERSITE"): os.environ.pop(k, None)   # the service file sets them for this process alone, not for the programs it starts
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    name_self("hive-dash.service", "hive-dash")   # keep this name: root's oom_score_adj timer finds the dash by it, and silently skips it if the two differ
    from urllib.parse import parse_qs, urlparse
    global USAGE
    usage = USAGE = Usage()
    threading.Thread(target=usage.run, daemon=True).start()
    threading.Thread(target=phone_watch, daemon=True).start()
    threading.Thread(target=lists_warm, daemon=True).start()
    threading.Thread(target=kb_index_warm, daemon=True).start()
    threading.Thread(target=sync_accounts, daemon=True).start()  # an account already signed in before the app first ran; does nothing without settings.json
    live_c, proj_c, usage_c, jobs_c = Cached(live, 1), CachedStale(projects, 60), Cached(usage.view, 2), Cached(Jobs().view, 2)
    machine_c = {k: Cached(lambda k=k: MACHINE_USAGE.view(k), 20) for k in MACHINE_USAGE.RANGES}
    machines_c = Cached(lambda: MACHINES.view(MACHINE_USAGE), 20)
    PROJ_FRESH[:] = [lambda: setattr(proj_c, "t", 0)]   # a project brought in (7e2): the next list reads the truth
    threading.Thread(target=live_warm, args=(live_c,), daemon=True).start()
    threading.Thread(target=proj_sweeper, daemon=True).start()
    if port == int((web_cfg() or {}).get("port") or 8077): L = designlist_mod(); L.warm.start(L, cad_mod(), kb_parts_ok, kb_path)   # designs drawn before they are opened; the live app only, not a copy an agent tries out
    threading.Thread(target=files_tmp_sweep, daemon=True).start()   # .upload-* a crash left in a Projects folder
    deliv_c = Cached(delivered_view, 2.5)
    def _goals():   # the home page's Goals list (goals_view.py): this machine's file, loaded by path; the release leaves it out, so no list shows there
        f = Path(__file__).resolve().with_name("goals_view.py")
        if not f.is_file(): return {"present": False, "goals": []}
        spec = importlib.util.spec_from_file_location("goals_view", f); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
        _goals.log = m.WORDLOG
        return m.goals(BOARD)
    goals_c = Cached(_goals, 15)
    def _goals_moved():   # root recorded a word since the last read: an approval just held in its box shows at the next look, not up to 15 s later
        try: return _goals.log.stat().st_mtime >= goals_c.t > 0
        except (OSError, AttributeError): return False
    web_c = Cached(web_stamp, 10)
    agent_costs = AgentCosts()
    subagents_c = Subagents()
    steps = Steps()  # the Ledger page's tool calls and words; the first look starts reading the session logs

    class H(BaseHTTPRequestHandler):
        def parse_request(self):
            self.asked = time.monotonic()   # set once the request line is in: a connection that sat idle first isn't a wait
            return super().parse_request()

        def send_response(self, code, message=None):
            """Every answer starts here, so this is how long the page waited for one; what the network then takes to carry it isn't counted."""
            t, self.asked = getattr(self, "asked", None), None
            if t is not None and self.command == "GET": record_slow(self.path, getattr(self, "route", ""), time.monotonic() - t, code, (getattr(self, "headers", None) or {}).get("User-Agent", ""))
            super().send_response(code, message)

        def send_static(self, f, ct):
            """The page's own css and js: revalidated on every load (no-cache), but an unchanged file answers 304 with no body,
            so a reload through the tunnel doesn't download its 1.4 MB of modules again."""
            st = f.stat(); tag = '"%x-%x"' % (st.st_mtime_ns, st.st_size)
            lm = email.utils.formatdate(int(st.st_mtime), usegmt=True)   # Chrome won't revalidate an HTTP/1.0 answer by ETag, only by date
            inm, ims = self.headers.get("If-None-Match"), self.headers.get("If-Modified-Since")
            # Through the tunnel each revalidation is a round trip (152 files took the person 13 s on a reload, 2026-11-10), so the browser may reuse a file for a minute there.
            # The tab's own stamp check (web_stamp) tells it to reload after a change; on this machine every load still revalidates.
            # An address with the file's version in it (index_html) is never asked for again: another version is another address.
            cache = "private, max-age=31536000, immutable" if self.path.partition("?")[2] == "v=" + file_version(st) else static_cache(getattr(self, "route", ""))
            if (tag in inm) if inm else ims == lm:
                self.send_response(304); self.send_header("ETag", tag); self.send_header("Last-Modified", lm); self.send_header("Cache-Control", cache); self.end_headers(); return
            gz = "gzip" in self.headers.get("Accept-Encoding", "") and st.st_size > 4096
            self.send(packed(f, st) if gz else f.read_bytes(), ct, cache=cache, etag=tag, modified=lm, gzipped=gz)   # private: only the browser keeps a copy, never the tunnel's edge

        def send(self, body, ct, status=200, cookie=None, framed_here=False, cache="no-store", etag=None, modified=None, gzipped=False):
            """body may be an iterator of chunks (tail_json, already gzipped when gzipped=True): written as they come, with no
            Content-Length; this server speaks HTTP/1.0, so the closed connection ends the answer."""
            stream = not isinstance(body, (bytes, bytearray))
            gz = gzipped or (not stream and len(body) > 4096 and "gzip" in self.headers.get("Accept-Encoding", ""))
            if gz and not stream and not gzipped: body = gzip.compress(body, 5)
            self.send_response(status)
            self.send_header("Content-Type", ct)
            if not stream: self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", cache)
            if etag: self.send_header("ETag", etag)
            if modified: self.send_header("Last-Modified", modified)
            if cookie: self.send_header("Set-Cookie", cookie)
            # Board text is written by agents: the page takes nothing from elsewhere and sends nothing anywhere.
            framing = "; frame-ancestors " + " ".join(("'self'", *(framed_here == "page" and word_shell() or ()))) if framed_here else "" if self.route == "open" else "; frame-ancestors 'none'" if not (self.route != "open" and "post" in self.can and word_shell()) else "; frame-ancestors " + " ".join(word_shell())  # the page can post as the person, so it can't sit in someone's frame; a TV page may sit in this site's own (the deck's single screen)
            frames = ""
            if self.route != "open" and ct.startswith("text/html") and "post" in self.can and (rb := word_shell("word_composer")): frames += " " + " ".join(rb)   # root's box in place of the composer (k3014)
            self.send_header("Content-Security-Policy", "default-src 'none'; connect-src 'self'; frame-src 'self'; manifest-src 'self'; worker-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'".replace("frame-src 'self'", "frame-src 'self'" + frames) + framing)
            # camera and mic for calls and the study call (study.js) on this site only; no screen capture, and nothing framed here gets them
            self.send_header("Permissions-Policy", "camera=(self), microphone=(self), display-capture=()")
            if self.route != "open": self.send_header("Referrer-Policy", "no-referrer")
            if gz: self.send_header("Content-Encoding", "gzip")
            self.end_headers()
            for b in (body if stream else (body,)):
                if b: self.wfile.write(b)

        def event_stream(self, q):
            """/api/events (dash-rethink 5b): one text/event-stream the page reads in place of its 1.5 s polls of /api/live, /api/log,
            /api/board, /api/approvals and /api/feedback-drafts, its 0.1-0.5 s polls of /api/drafts and (5c) its 3-5 s polls of
            /api/inbox, /api/usage, /api/delivered and /api/shown. Each message is JSON with only what changed: board and log from the
            stream's own offsets (?board=, ?log=), live when it moved (the clock-only fields don't count) or 15 s on, approvals,
            feedback drafts, delivered marks, shown threads and the inbox on a change, usage as a delta from the page's version
            (?usage=&uepoch=, as /api/usage?since=&epoch=; with ?uask=1 a page that needs the whole is told {ask: true}), and the drafts of the threads in ?threads=. The same
            rules as the separate reads: admit() ran for this request, and drafts and what agents are doing need a full sign-in.
            It ends with a "bye" after EVENTS_LIFE, so the page opens a new one and its sign-in is checked again."""
            num = lambda k: int(v) if (v := (q.get(k) or [""])[0]).isdigit() else 0
            offs = {"board": num("board"), "log": num("log")}
            ths = [t for t in (q.get("threads") or [""])[0].split(",") if re.fullmatch(r"[A-Za-z0-9_-]{1,64}", t)][:8]
            full = self.route != "outside" or self.mode == "full"
            quiet = lambda v: {k: quiet(x) for k, x in v.items() if k not in ("now", "waited")} if isinstance(v, dict) else [quiet(x) for x in v] if isinstance(v, list) else v
            ask = (q.get("uask") or [""])[0] == "1"   # the page reads the whole figures itself (/api/usage, gzipped): here they were 11 MB in the first message, before anything else in it
            uver, uep = (num("usage") if (q.get("usage") or [""])[0].isdigit() else None), (q.get("uepoch") or [""])[0]
            inbox = self.route != "open"   # /api/inbox's own rule: the open route has no inbox
            sent, at = {}, {"live": 0.0, "slow": 0.0, "drafts": 0.0, "inbox": 0.0, "ping": time.monotonic(), "let": time.monotonic()}
            end = time.monotonic() + EVENTS_LIFE
            let_in = lambda: (web_cfg() or {}).get("tailnet") if self.route == "tailnet" else None   # which devices get in; a change ends a phone's stream within a second (E454)
            let0 = self.let0 if self.route == "tailnet" else None   # as it was when admit() let this phone in, so a change during that counts too
            yield b"retry: 3000\n\n"
            while time.monotonic() < end:
                t, out = time.monotonic(), {}
                if t - at["let"] >= 1:
                    if let_in() != let0: break
                    at["let"] = t
                for k, f in (("board", BOARD), ("log", LOG)):
                    try: size = f.stat().st_size
                    except OSError: continue
                    if size == offs[k]: continue
                    r = json.loads(b"".join(tail_json(f, offs[k])))
                    if r["items"] or r["offset"] < offs[k]: out[k] = r
                    offs[k] = r["offset"]
                if t - at["live"] >= 1:
                    lv = {**agents_for(live_c.get(), full), "web": web_c.get()}
                    if self.route != "open": lv["starter"] = starter_up()
                    sig = json.dumps(quiet(lv), default=str, sort_keys=True)
                    if sig != sent.get("live") or t - at.get("liveSent", 0) >= 15 or out: out["live"], sent["live"], at["liveSent"] = lv, sig, t
                    at["live"] = t
                if t - at["slow"] >= 1.5:
                    for k, get in (("approvals", approvals_list), ("fdrafts", feedback_drafts_list), ("delivered", deliv_c.get), ("shown", shown_now)):
                        v = get(); sig = json.dumps(v, default=str, sort_keys=True)
                        if sig != sent.get(k): out[k], sent[k] = v, sig
                    u = usage_c.get(); sig = json.dumps([u.get("ver"), u.get("epoch"), u.get("logins"), u.get("scanning"), u.get("stop_pct"), u.get("providers"), u.get("login_order")], default=str, sort_keys=True)
                    if sig != sent.get("usage"):   # only the session files that changed since the version this page holds (?usage=&uepoch=, then what this stream sent)
                        v = usage_since(u, {"since": [str(uver)], "epoch": [uep]} if uver is not None else {}); sent["usage"] = sig
                        if ask and not v.get("delta"):
                            if sent.get("asked") != u.get("epoch"): out["usage"], sent["asked"] = {"ask": True}, u.get("epoch")   # once: the page opens a new stream when it has them
                        else: out["usage"], uver, uep = v, u.get("ver"), u.get("epoch")
                    at["slow"] = t
                if inbox and t - at["inbox"] >= 3:   # the old 3 s poll's pace: it walks the whole index
                    v = inbox_view(); sig = json.dumps(v, default=str, sort_keys=True)
                    if sig != sent.get("inbox"): out["inbox"], sent["inbox"] = v, sig
                    at["inbox"] = t
                if ths and t - at["drafts"] >= 0.1:
                    for th in ths:
                        v = drafts_in(th, True) if full else []
                        if t - at.get("d:" + th, 0) < draft_gap(v): continue   # sent whole each time: a long one less often
                        sig = json.dumps(v, default=str, sort_keys=True)
                        if sig != sent.get("d:" + th): out.setdefault("drafts", {})[th], sent["d:" + th], at["d:" + th] = v, sig, t
                    at["drafts"] = t
                if out:
                    yield b"data: " + json.dumps(out, default=str).encode() + b"\n\n"; at["ping"] = t
                elif t - at["ping"] >= 15:
                    yield b"data: {}\n\n"; at["ping"] = t   # a message, not a comment: the page's watchdog sees it (store.js streamTick)
                time.sleep(0.1)
            yield b"event: bye\ndata: {}\n\n"

        def send_pdf_part(self, f, which, src=None):
            """?pdf=info or ?pdf=N for a PDF the caller already found and may show."""
            try:
                if which == "info": return self.send(json.dumps(pdf_info(f, src)).encode(), "application/json")
                return self.send(pdf_page_png(f, which, src), "image/png", cache="private, max-age=600")
            except (ValueError, subprocess.SubprocessError, OSError) as e: return self.deny(404, "that page couldn't be drawn: " + str(e)[:200])

        def send_file(self, path, view=False, pdfp=None):
            """A post's file. Agents and Slack write these, so nothing here runs in the page's origin:
            sandboxed, no sniffing, and only plain images open in the tab.
            view=True opens an .html file as a page, which is how someone sees a draft website. Its scripts run in a sandbox with
            no origin (no cookies, no reading the dash) and no network at all, so the page has to carry its own styles and pictures."""
            m = re.fullmatch(r"/files/([0-9a-f]{12}|groups/[A-Za-z0-9_][A-Za-z0-9_-]*)/([A-Za-z0-9_][A-Za-z0-9_.-]*)", path)   # groups/<focus>/: a group's own files (E37b)
            f = HOME_FILES / m[1] / m[2] if m else None
            if not f or f.is_symlink() or f.parent.is_symlink() or not f.is_file() or not f.resolve().is_relative_to(HOME_FILES.resolve()): return self.send_error(404)
            if pdfp and f.suffix.lower() == ".pdf": return self.send_pdf_part(f, pdfp)
            ct = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp"}.get(f.suffix.lower())
            if view and f.suffix.lower() == ".svg": ct = "image/svg+xml"   # only ?view=1, for the preview's <img>; the sandbox CSP below stops its scripts if opened in a tab
            page = view and f.suffix.lower() in (".html", ".htm")
            if page: ct = "text/html; charset=utf-8"
            pdf = view and f.suffix.lower() == ".pdf"   # only ?view=1: the viewer frames it; the browser's own PDF viewer needs a CSP without "sandbox"
            if pdf: ct = "application/pdf"
            vid = (VIDEO_TYPES.get(f.suffix.lower()) or AUDIO_TYPES.get(f.suffix.lower())) if view else None   # only ?view=1: the preview plays it in a <video>/<audio>, with seeking (Range)
            if vid: ct = vid
            size = f.stat().st_size; lo, hi = 0, size - 1
            rm = vid and re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range") or "")
            if rm and (rm[1] or rm[2]):
                if rm[1]: lo = int(rm[1]); hi = min(int(rm[2]), size - 1) if rm[2] else size - 1
                else: lo = max(0, size - int(rm[2]))
                if lo > hi or lo >= size: return self.send_error(416)
            else: rm = None
            self.send_response(206 if rm else 200)
            if rm: self.send_header("Content-Range", f"bytes {lo}-{hi}/{size}")
            if vid: self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Type", ct or "application/octet-stream")
            self.send_header("Content-Length", str(hi - lo + 1))
            self.send_header("Content-Disposition", ("inline" if ct else "attachment") + f'; filename="{f.name}"')
            self.send_header("Content-Security-Policy", PAGE_CSP if page else "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'" if pdf else "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:" if ct == "image/svg+xml" else "sandbox; default-src 'none'")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            with f.open("rb") as src:
                src.seek(lo)
                if rm or vid: shutil.copyfileobj(_Limit(src, hi - lo + 1), self.wfile)
                else: shutil.copyfileobj(src, self.wfile)

        def send_logo(self):
            """Sandboxed like any file from a person: an SVG opened by its address can't run in the app's origin."""
            try: b = BRAND_LOGO.read_bytes()
            except OSError: return self.send_error(404)
            ct = logo_type(b)
            if not ct: return self.send_error(404)
            self.send_response(200)
            self.send_header("Content-Type", ct)
            self.send_header("Content-Length", str(len(b)))
            self.send_header("Content-Security-Policy", "sandbox; default-src 'none'")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", "private, max-age=86400")
            self.end_headers()
            self.wfile.write(b)

        def send_kb_page(self, f):
            """A project's html page, for the preview to frame (?view=1), or its .svg for an <img>: redacted like any text, then served under the same sandbox as one from a post (R111).
            One over KB_PAGE_MAX is a line that says so: a 404 looked like a file that is gone."""
            size = f.stat().st_size; big = size > KB_PAGE_MAX; svg = f.suffix.lower() == ".svg" and not big
            try: body = f'<!doctype html><meta charset="utf-8"><p style="font: 16px system-ui; margin: 2em">This page is {size / 1048576:.0f} MB, too big to show here. Download it instead.</p>'.encode() if big else redact(kb_bytes(f, KB_PAGE_MAX).decode(errors="replace")).encode()
            except OSError: return self.send_error(404)
            self.send_response(413 if big else 200)
            self.send_header("Content-Type", "image/svg+xml; charset=utf-8" if svg else "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Content-Disposition", "inline")
            self.send_header("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:" if svg else PAGE_CSP)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def send_drawing(self, body, ct, cache="private, max-age=604800, immutable", packed=False):
            """A design's drawing or picture. An SVG can hold a script, so it is sandboxed: opened by itself it runs nothing. packed: gzipped already, for a browser that takes that."""
            gz = not ct.startswith(("image/png", "image/jpeg", "image/webp")) and "gzip" in self.headers.get("Accept-Encoding", "")
            if gz and not packed: body = gzip.compress(body, 5)
            self.send_response(200)
            self.send_header("Content-Type", ct)
            self.send_header("Content-Length", str(len(body)))
            if gz: self.send_header("Content-Encoding", "gzip")
            self.send_header("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", cache)
            self.end_headers(); self.wfile.write(body)

        def send_saved(self, got):
            """A download as kb_saved() made it, or 404."""
            if not got: return self.send_error(404)
            body, name, ct = got
            self.send_response(200)
            self.send_header("Content-Type", ct); self.send_header("Content-Length", str(len(body)))
            self.send_header("Content-Disposition", f'attachment; filename="{name}"')
            self.send_header("Content-Security-Policy", "sandbox; default-src 'none'"); self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", "no-store"); self.end_headers(); self.wfile.write(body)

        def send_kb_raw(self, rel, view=False, pdfp=None, f=None, root=None):
            """An image or PDF for the Knowledge page. Text never comes this way, so it can't skip the redaction; nothing here runs in the page's origin.
            f: a file already checked, a design's picture or drawing as designlist.serve() found it; root: the folder it has to be in, when that is the drawings' cache."""
            f = f or kb_path(rel); ct = KB_IMAGE.get(f.suffix.lower()) if f else None
            if view and f and f.is_file() and f.suffix.lower() in (".html", ".htm", ".svg"): return self.send_kb_page(f)
            if not f or not f.is_file() or not (ct or f.suffix.lower() == ".pdf") or f.stat().st_size > KB_RAW_MAX: return self.send_error(404)
            try: src = kb_src(f, root)
            except OSError: return self.send_error(404)
            if pdfp and not ct:
                with src: return self.send_pdf_part(f, pdfp, src)
            size = os.fstat(src.fileno()).st_size
            name = re.sub(r"[^A-Za-z0-9_.-]", "_", f.name)
            self.send_response(200)
            pdf_view = view and not ct   # a PDF shown in the preview panel (?view=1): inline, frameable by this site only
            self.send_header("Content-Type", "application/pdf" if pdf_view else ct or "application/octet-stream")
            self.send_header("Content-Length", str(size))
            self.send_header("Content-Disposition", ("inline" if ct or pdf_view else "attachment") + f'; filename="{name}"')
            self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'" if pdf_view else "sandbox; default-src 'none'")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            with src: shutil.copyfileobj(_Limit(src, size), self.wfile)

        route, can, signed, signer, mode, full_left, secrets_on, simple = "open", OPEN_CAN, False, None, None, 0, False, False
        email = ""   # the signed claim's email on the outside route: a door's people file is checked against it
        full_iat = signin_key = None

        def deny(self, code, why):
            self.send(json.dumps({"error": why}).encode(), "application/json", status=code)

        def mark_test(self):
            REQ.test = any(c.strip().startswith(f"h2_test_{port}=") for c in (self.headers.get("Cookie") or "").split(";"))   # TEST_PERSON
            return REQ.test

        def test_no(self, why):   # a refusal by the test lock; the body may still be unread, so the connection ends with it
            self.close_connection = True
            self.deny(403, "refused for a test session: " + why)

        def admit(self, path, page=False):
            """Sets route, can and signed for this request, or answers it and returns False. Checked on every request."""
            self.mark_test()
            web = web_cfg()
            if web is None: return True  # the open dash: no web.json here, as on a site that hasn't set one up
            self.route, self.can, self.signed, self.signer, self.simple, self.email = "refused", (), False, None, False, ""; self.own_site = False; self.full_iat = self.signin_key = None
            if web.get("broken"): self.deny(500, "web.json is missing or can't be read, so nothing is served. Fix or delete it, then run hive web --setup"); return False
            hd = {k.lower(): v for k, v in self.headers.items()}
            route = route_of(hd, self.client_address[0], port, web)
            if route == "refused": self.deny(403, "this address isn't one of this app's"); return False
            if not same_origin(hd, page_nav=page): self.deny(403, "request from another site"); return False
            self.route = route
            if route == "outside":
                out = profile_for(web.get("outside") or {}, hd.get("host"))
                claims = verify_access(hd.get("cf-access-jwt-assertion"), out.get("access") or {})
                if not claims:
                    self.deny(403, "outside access needs a valid Cloudflare Access token"); return False
                # the person's own input keeps full going: the page says so on the requests it makes just after a click or key, and any POST is one
                allowed = person_can(claims, out, active=self.command == "POST" or hd.get("x-hive-active") == "1")
                if not allowed: self.deny(403, "this sign-in isn't on this app's list"); return False
                self.signer = signer_of(claims, out); self.email = str(claims.get("email") or "").strip().lower()
                self.own_site = out is (web.get("outside") or {})   # the main profile, not a site's own
                if not self.own_site: self.signer = f"{self.signer} at {site_key(hd.get('host'))}"[:80]  # a site's own profile: the post says which name it came in on
                # web.json "simple": sign-ins that open in simple mode until their browser says otherwise. Presentation only, so a bad value just means no.
                names = web.get("simple")
                self.simple = isinstance(names, list) and str(claims.get("email") or "").strip().lower() in {str(n).lower() for n in names}
                (self.can, self.mode, self.full_left), self.signed = allowed, True
                self.full_iat = claims.get("iat"); self.signin_key = hashlib.sha256(json.dumps([self.email, claims.get("iat"), claims.get("aud"), claims.get("sub")], default=str).encode()).hexdigest()
                # web.json "add_logins": sign-ins that may also sign the Hive in to its accounts, for someone who owns the account but shouldn't have full. Only ever adds that one cap; a bad value means no.
                names = web.get("add_logins")
                if isinstance(names, list) and "logins" not in self.can and str(claims.get("email") or "").strip().lower() in {str(n).lower() for n in names}: self.can = (*self.can, "logins")
                if self.mode == "view":   # read-only: nothing they send is taken. Every POST (a prompt, an upload, stop, kill, an approval, any switch) and
                    # every GET that needs post or stop (the call chat, the phone, the box) is refused here, before any route runs; no list to keep in step
                    self.can = tuple(c for c in self.can if c in ("read", "files"))
                    need = GET_CAP.get(path) or ("post" if path.startswith("/api/phone/") else None)
                    if self.command not in ("GET", "HEAD") or need in ("post", "stop") or path.startswith("/api/phone"):
                        self.deny(403, VIEW_REFUSED); return False
            elif route == "tailnet":   # tailscale serve on :8446: one of the person's pinned devices (tailnet_person); no cookie is set or read here
                login = tailnet_person(list(self.headers.items()), peer_uid(self.client_address, self.connection) if self.client_address[0] in ("127.0.0.1",) else None, web)
                if not login: self.deny(403, "this device isn't one of this app's tailnet devices"); return False
                self.can, self.signed, self.email = CAPS, True, login; self.let0 = web.get("tailnet")
                self.signer = f"{signer_of({'email': login}, web.get('tailnet'))} at tailnet"[:80]
                self.own_site = True
                self.signin_key = hashlib.sha256(f"tailnet|{login}".encode()).hexdigest()
            elif has_session(hd.get("cookie"), web, port):
                self.can, self.signed = CAPS, True; self.signin_key = "local"
            sites = (web.get("outside") or {}).get("sites")
            self.secrets_on = secrets_allowed(web, site=route == "outside" and isinstance(sites, dict) and site_key(hd.get("host")) in {site_key(k) for k in sites})
            if not self.secrets_on: self.can = tuple(c for c in self.can if c != "secrets")  # off unless web.json says so, or this is a consumer install; no route can set it
            return True

        def shared(self, sid, sub=None, door_si=False, q=None, post=False):
            """GET /s/ID: one share link's page (share_links.py), and nothing else of the app. Anyone: whoever reaches it. People: the
            reader's email from the door's signed token must be on the link, or the reader is the app's own person.
            A live chat link (kind chat) goes on to live() with the rest of the path (sub), only behind the /si/ door."""
            web, L = web_cfg(), SHARE_LINKS
            def note(code, title, words):
                self.send_response(code)
                for k, v in L.HEADERS.items(): self.send_header(k, v)
                b = L.note_page(title, words).encode(); self.send_header("Content-Type", "text/html; charset=utf-8"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
            if web is not None and web.get("broken"): return note(500, "Not available", "This app can't open links right now.")
            hd = {k.lower(): v for k, v in self.headers.items()}
            route = "open" if web is None else route_of(hd, self.client_address[0], port, web)
            if route == "refused": return self.deny(403, "this address isn't one of this app's")
            rec, page_ = L.get(HOME, sid)
            if not rec: return note(404, "This link is off", "Whoever shared this turned the link off, or it never existed.")
            chat, asks = rec.get("kind") == "chat", page_asks(rec)
            if chat and not live_share_on(): return note(404, "This link is off", "Live chat links are switched off on this app.")
            if sub in ("/ask", "/frame"):   # E379: a page that may ask the model, only behind the /si/ door (never a live chat link's post)
                if chat or not asks or not door_si or post != (sub == "/ask"): return note(404, "Not here", "This link opens one page.")
            elif (sub is not None or post) and not chat: return note(404, "Not here", "This link opens one page.")
            if asks and not door_si:   # its page asks as a signed-in person: always at /si/ID
                self.send_response(302); self.send_header("Location", f"/si/{sid}"); self.send_header("Content-Length", "0"); self.send_header("Cache-Control", "no-store"); self.end_headers(); return
            if chat and (not door_si or sub is None) and not post:   # always behind the door that asks for sign-in, at /si/ID/
                self.send_response(302); self.send_header("Location", f"/si/{sid}/"); self.send_header("Content-Length", "0"); self.send_header("Cache-Control", "no-store"); self.end_headers(); return
            owner, email = route in ("open", "local", "tailnet"), ""
            if route == "local" and web is not None: owner = has_session(hd.get("cookie"), web, port)
            if route == "tailnet": owner = bool(tailnet_person(list(self.headers.items()), peer_uid(self.client_address, self.connection) if self.client_address[0] == "127.0.0.1" else None, web))
            if route == "outside":
                out = profile_for(web.get("outside") or {}, hd.get("host"))
                acc = dict(out.get("access") or {}); acc.pop("emails", None)   # the signature, not the app's list: the link has its own
                jwt = hd.get("cf-access-jwt-assertion") or next((c.split("=", 1)[1].strip() for c in (hd.get("cookie") or "").split(";")
                        if c.strip().startswith("CF_Authorization=")), "")   # an open rule in front sends no header; the door's own cookie still comes, and is checked the same way
                claims = verify_access(jwt, acc) or {}
                sa = acc.get("share_aud")   # the share doors' own Access apps (/s/*, /si/*), each with its own audience: one, or a list
                for aud in ([sa] if isinstance(sa, str) else sa if isinstance(sa, list) else []):
                    if claims: break
                    if isinstance(aud, str) and aud.strip(): claims = verify_access(jwt, {**acc, "aud": aud.strip()}) or {}
                email = str(claims.get("email") or "").strip().lower()
                if out is (web.get("outside") or {}) and "people" not in out:   # no people list: anyone the app's own door lets in
                    owner = bool(verify_access(jwt, out.get("access") or {}))
                else:   # with a people list: its full people, by the signed email (from either audience)
                    ppl = out.get("people") if isinstance(out.get("people"), dict) else {}
                    owner = bool(email) and {str(k).strip().lower(): v for k, v in ppl.items()}.get(email) == "full"
            why = L.may_open(rec, owner, email)
            if why == "signin": return note(401, "Sign in to open this", "This link is for named people. Open it again and sign in with the email it was shared with.")
            if why == "other": return note(403, "This link is for someone else", f"You're signed in as {email}, which isn't one of the emails this was shared with.")
            if chat: return self.live(rec, sid, sub, owner, email, route, hd, q or {}, post)
            if sub == "/ask": return self.page_ask(rec, sid, email, route, hd)
            hds = L.HEADERS
            if asks and sub is None:   # the wrapper: the page in a sandboxed frame, asking through the wrapper's one script
                nonce = secrets.token_urlsafe(16)
                page_ = ask_wrapper(sid, rec.get("title"), nonce)
                hds = {**L.HEADERS, "Content-Security-Policy": f"default-src 'none'; script-src 'nonce-{nonce}'; style-src 'unsafe-inline'; connect-src 'self'; "
                                                               f"frame-src {self.own_src(f'/si/{sid}/frame')}; img-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}
            elif sub == "/frame":   # only the wrapper on this host may hold the frame
                page_ = ask_frame(page_)
                hds = {**L.HEADERS, "Content-Security-Policy": L.HEADERS["Content-Security-Policy"] + f"; frame-ancestors {self.own_src()}"}
            if not owner and sub is None: L.opened(HOME, sid)
            b = page_.encode()
            self.send_response(200)
            for k, v in hds.items(): self.send_header(k, v)
            self.send_header("Content-Type", "text/html; charset=utf-8"); self.send_header("Content-Length", str(len(b))); self.end_headers()
            if self.command != "HEAD": self.wfile.write(b)

        def own_src(self, path=""):
            """E379: this request's Host as a CSP host-source (no scheme, so it keeps the page's own), path added; 'self' if the Host is odd."""
            h = self.headers.get("Host") or ""
            return h + path if re.fullmatch(r"(?:[A-Za-z0-9-]+\.)*[A-Za-z0-9-]+(?::\d{1,5})?|\[[0-9A-Fa-f:.]+\](?::\d{1,5})?", h) else "'self'"

        def page_ask(self, rec, sid, email, route, hd):
            """E379: POST /si/ID/ask, one question from a people link's page to the small model, after shared() checked the reader.
            The asker must be an email on the link (the owner asks in the app), under the link's daily cap; each call is logged."""
            self.route, self.can, self.signed = route, (), False   # send() reads these: no capability, so frame-ancestors 'none'
            J = "application/json"
            def err(code, words): return self.send(json.dumps({"error": words}).encode(), J, status=code)
            if not same_origin(hd) or self.headers.get("X-Hive-Dash") != "1": return err(403, "not from this page")
            try: n = int(self.headers.get("Content-Length") or 0)
            except ValueError: n = -1
            if not 0 < n <= 20_000: return err(413, "too long")
            try: d = json.loads(self.rfile.read(n))
            except ValueError: return err(400, "that wasn't JSON")
            question = (d if isinstance(d, dict) else {}).get("q")
            if not isinstance(question, str) or not question.strip() or len(question) > PAGE_MODEL.MAX_Q: return err(400, f"a question is 1 to {PAGE_MODEL.MAX_Q} characters")
            w = web_cfg() or {}
            pc, why = PAGE_MODEL.ready(HOME, w)
            if pc is None:   # a paused or missing provider, no key or a spent month takes nothing off the link's cap
                SHARE_LINKS.log_ask(HOME, sid, email, question, False, why)
                return err(503, why)
            tot = w.get("page_model_daily")
            got = SHARE_LINKS.may_ask(HOME, sid, email, total=tot if isinstance(tot, int) and 0 < tot <= 10_000 else SHARE_LINKS.ASK_DAILY)
            if got:
                SHARE_LINKS.log_ask(HOME, sid, email, question, False, got[1])
                return err(*got)
            answer, why, cost = None, "The page's model didn't answer.", True
            try: answer, why, cost = PAGE_MODEL.ask(HOME, w, question.strip(), rec.get("title") or "")
            finally:
                SHARE_LINKS.ask_done(HOME, sid, refund=not cost)   # the next question may go; one that cost nothing gives its count back
                SHARE_LINKS.log_ask(HOME, sid, email, question, bool(answer), why or "")
            return self.send(json.dumps({"answer": answer}).encode(), J) if answer else err(502, why)

        def live(self, rec, sid, sub, owner, email, route, hd, q, post):
            """A live chat link's own routes, after shared() checked the reader. Nothing else of the app answers here."""
            self.route, self.can, self.signed = route, (), False   # send() reads these: no capability, so no frames and frame-ancestors 'none'
            J = "application/json"
            def err(code, words): return self.send(json.dumps({"error": words}).encode(), J, status=code)
            if post:
                if not same_origin(hd) or self.headers.get("X-Hive-Dash") != "1": return err(403, "not from this page")
                if owner: return err(403, "This is your own conversation: write in the app.")
                try: n = int(self.headers.get("Content-Length") or 0)
                except ValueError: n = -1
                if not 0 < n <= 20_000: return err(413, "too long")
                try: d = json.loads(self.rfile.read(n))
                except ValueError: return err(400, "that wasn't JSON")
                text = str((d if isinstance(d, dict) else {}).get("text") or "").strip()
                if not text: return err(400, "write something first")
                if len(text) > LIVE_MAX: return err(400, f"at most {LIVE_MAX} characters")
                why = SHARE_LINKS.may_send(HOME, sid)
                if why: return err(429, why)
                try: return self.send(json.dumps(live_post(rec, email, text)).encode(), J)
                except (ValueError, OSError, subprocess.SubprocessError) as e: return err(502, str(e) or "the message wasn't sent")
            if sub == "/":
                if not owner: SHARE_LINKS.opened(HOME, sid)
                return self.send((UI_DIR / "guest.html").read_bytes(), "text/html; charset=utf-8")
            if sub == "/api/posts":
                after = (q.get("after") or [""])[0]
                return self.send(json.dumps({**live_posts(rec, after if re.fullmatch(r"[0-9a-f]{6,20}", after) else ""),
                                             "me": "" if owner else SHARE_LINKS.guest_name(email), "owner": owner,
                                             "files": live_files_for(rec.get("thread"))}, default=str).encode(), J)
            if sub in ("/api/kb/open", "/api/kb/raw"):   # the preview panel's reads, only inside this conversation's projects and its messages' files (live_files, live_attached; off by default)
                rel = (q.get("path") or [""])[0]
                if not live_files_for(rec.get("thread")) and not live_attached(rec.get("thread")): return self.send_error(404)
                if sub == "/api/kb/open":
                    try: got = live_file_open(rec.get("thread"), rel)
                    except (OSError, ValueError): got = None
                    return self.send(json.dumps(got).encode(), J) if got else err(404, "not found")
                got = live_file_path(rec.get("thread"), rel)
                if not got or not live_raw_type(got[0].name): return self.send_error(404)
                f, root = got[0], live_root(got).resolve(); is_pdf = f.suffix.lower() == ".pdf"; part = (q.get("pdf") or [""])[0]
                if is_pdf and part:   # the panel draws a PDF page by page; a failure says nothing of the paths here, as send_pdf_part's words would
                    try:
                        if f.stat().st_size > KB_RAW_MAX: raise ValueError("too big")
                        with kb_src(f, root) as src: out = json.dumps(pdf_info(f, src)).encode() if part == "info" else pdf_page_png(f, part, src)
                    except (ValueError, OSError, subprocess.SubprocessError): return err(404, "that page couldn't be drawn")
                    return self.send(out, "application/json" if part == "info" else "image/png", cache="no-store")
                return self.send_kb_raw(rel, is_pdf and q.get("view") == ["1"], f=f, root=root)
            if sub in ("/api/cad/layout", "/api/cad/bin"):   # a chip layout in the preview panel: the same files, read only; what goes wrong is said without a path
                th, arg = rec.get("thread"), lambda k: (q.get(k) or [""])[0]
                if not live_files_for(th) and not live_attached(th): return self.send_error(404)
                try: got = live_layout(th, arg("path")) if sub == "/api/cad/layout" else live_pack(th, arg("path"), arg("key"), arg("f"))
                except designlist_mod().chipfile.Busy: return err(503, "another layout is being read; try again in a minute")
                except (ValueError, OSError, RuntimeError, LookupError, subprocess.SubprocessError): return err(404, "that layout couldn't be drawn")
                if got is None: return err(404, "not found")
                return self.send_drawing(got, "application/octet-stream", "no-store") if sub == "/api/cad/bin" else self.send(json.dumps(got, separators=(",", ":")).encode(), J)
            m = re.fullmatch(r"/w/((?:css|js)(?:/[a-zA-Z0-9_-]+)*/[a-zA-Z0-9_-]+\.(?:js|css))", sub or "")
            if m:
                f = UI_DIR / m[1]
                if f.is_symlink() or not f.is_file(): return self.send_error(404)
                return self.send_static(f, UI_CT[f.suffix])
            m = re.fullmatch(r"/w/(vendor(?:/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)+\.(?:js|css|woff2))", sub or "")   # no segment starts with a dot
            if m:
                f = UI_DIR / m[1]
                if f.is_symlink() or not f.is_file(): return self.send_error(404)
                return self.send(f.read_bytes(), UI_CT[f.suffix], cache="private, max-age=86400")
            return self.send_error(404)

        def piano(self, u, n=None):
            """The piano teacher (modules/piano/piano.py): its page and its calls, for the owner's sign-in. A ValueError from it is words for the person."""
            if u.path == "/piano": self.send_response(302); self.send_header("Location", "/piano/"); self.send_header("Content-Length", "0"); self.end_headers(); return
            if self.route == "open" or not PIANO_PY.is_file(): return self.deny(404, "not found")   # it keeps the owner's practice, so never without a sign-in
            q = urllib.parse.parse_qs(u.query)
            try:
                m = piano_mod()
                if n is None: b, ct, cache = m.get(u.path, q); return self.send(b, ct, cache=cache)
                if not 0 < n <= m.POST_SIZE.get(u.path[len("/api/piano/"):], 0): return self.deny(413, "too big")
                body = self.rfile.read(n)
                if self.session_ended(): return self.deny(401, "not signed in")
                return self.send(m.post(u.path, q, body), "application/json")
            except KeyError: return self.deny(404, "not found")
            except (ValueError, TypeError) as e: return self.deny(400, str(e)[:300])
        def session_ended(self):
            """Asked again once a request's body is in, which can be long after the door was passed: a local session that ended meanwhile (going_bare, a new secret) changes nothing."""
            return self.route == "local" and not ((web := web_cfg()) and web.get("secret") and has_session(self.headers.get("cookie"), web, port))

        def phone(self, u, n=None):
            """The phone module's call service (modules/phone, on its socket; phone_http), passed through: calls, rings, the person's speech."""
            if n is not None and not 0 <= n <= 20_000_000: return self.deny(413, "too big")
            body = self.rfile.read(n) if n else b""
            if n and self.session_ended(): return self.deny(401, SIGNED_OUT)
            path = u.path[len("/api/phone"):] + (f"?{u.query}" if u.query else "")
            if u.path.rstrip("/") == "/api/phone/transcribe" and n is not None:   # dictation: saved on the machine first, then words in the background
                if not body: return self.deny(400, "no audio")
                jid = dictation_start(body, self.headers.get("Content-Type") or "application/octet-stream")
                r = dictation_wait(jid, 75)   # under Cloudflare's ~100 s cut; a longer memo is fetched by id
                return self.send(json.dumps(r).encode(), "application/json", status=200 if "pending" not in r else 202)
            if (m := re.fullmatch(r"/api/phone/transcribe/([0-9a-z-]{10,40})", u.path)) and n is None:
                return self.send(json.dumps(dictation_wait(m[1], 25)).encode(), "application/json")
            wait = 60
            lim = {"X-Hive-Via": "limited"} if "config" not in self.can else None   # G1d: as person_post's limited; the phone marks that call's posts via limited and walls its brains
            try: st, b = phone_http("POST" if n is not None else "GET", path, body if n is not None else None, self.headers.get("Content-Type") or "application/octet-stream", timeout=wait, extra=lim)
            except TimeoutError: return self.deny(504, f"the phone service took over {wait} s to answer")
            except OSError: return self.deny(503, "the phone service isn't running (systemctl --user start hive-phone)")
            return self.send(b, "audio/wav" if b[:4] == b"RIFF" else "application/json", status=st)   # /say answers with wav (Read aloud)

        def buy_person(self):
            """Buying's sign-in, sign-out and delivery details: only the person's own app, through Cloudflare (full) or a pinned tailnet device.
            Not the local cookie: agents on this machine can read it, so a curl from here must never start a Link sign-in (warden 112409231096)."""
            return "logins" in self.can and getattr(self, "route", None) in ("outside", "tailnet") and self.full_signin() and getattr(self, "own_site", False)   # not a site's own full person

        def shop_person(self, out=False):
            """The factory's sign-in and the cart: buy_person, or the owner in the app on the machine itself, on a released Hive whose sandbox works. There an agent
            can't read the local cookie, and a request from an agent's own process is refused as well. Never an app without a sign-in, never a Hive that runs
            bare, and never its maker's own machine, whose agents have no sandbox. out: only to sign out, which works also where nobody may sign in any more."""
            if self.buy_person(): return True
            m = shoplock()
            return bool(getattr(self, "route", None) == "local" and self.signed and "logins" in self.can and WEB.exists() and m and hasattr(m, "cartpack") and not m.makers()
                        and (out or m.may_sign_in() == "") and may_be_boxed() and SANDBOX.get().get("state") == "works" and not peer_agent(self.client_address, self.connection))

        def order_person(self):
            """Who may take an order card off the page (CartRun.off, goal-to-board G10ha): the owner in their own app, outside or on the machine itself. Never an
            agent's own process: an agent closes its own cards with the order command, where the ledger says who did it."""
            return bool(self.buy_person() or self.shop_told())

        def may_off(self, v):
            """The orders as read, with "off" on each card this reader may take off the page."""
            if isinstance(v, dict) and self.order_person():
                for o in v.get("orders") or []:
                    if isinstance(o, dict) and CartRun.can_off(o): o["off"] = True
            return v

        def shop_told(self):
            """Who an order card tells why this Hive can't fill the cart while its sandbox is off or doesn't work (CartRun.told): the owner in the app on the machine
            itself. It opens nothing: every press still asks shop_person()."""
            return bool(getattr(self, "route", None) == "local" and self.signed and "logins" in self.can and WEB.exists() and not peer_agent(self.client_address, self.connection))

        def full_signin(self):
            """The owner's full sign-in: outside in full mode, or the local session. The board page's bridge and the doors need it."""
            return (getattr(self, "route", None) == "outside" and getattr(self, "mode", None) == "full") or (getattr(self, "route", None) in ("local", "tailnet") and self.signed)

        def guide_who(self):
            """Whose guide ticks these are: "owner" on this machine, on the tailnet and on the owner's own names outside, in full mode or after it ran out; else the sign-in's address. "" when the app can't tell.
            A second person with full on the owner's names shares them: full is the owner's own sign-in everywhere in this app."""
            own = self.route == "outside" and self.mode in ("full", "expired") and getattr(self, "own_site", False)   # not a site's own full person
            return "owner" if own or self.route in ("local", "tailnet") and self.signed else self.email if self.route == "outside" else ""

        def kb_wipe_may(self):
            """Who may wipe the knowledge base or put a copy back: a full sign-in with both the files and settings rights, on this
            Hive's own name (not a site's), from this user's connection (as Kill), from this page. None if allowed, else why not."""
            if not self.full_signin() or not {"files", "config"} <= set(self.can): return "this needs a full sign-in with the files and settings rights"
            if self.route == "outside" and not getattr(self, "own_site", False): return "this isn't offered on a site's own name"
            if not may_kill(os.getuid() if self.client_address[0] == "unix" else peer_uid(self.client_address, self.connection)): return "this connection belongs to another user on the machine"
            if self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin": return "request from another site"
            return None

        def apps_may(self):
            """Who sees and presses the connected apps switch (E456): the owner's full sign-in, as for a knowledge wipe, and on this machine not an agent."""
            if self.route == "open": return "this app has no sign-in set up, so it can't tell who is pressing"
            why = self.kb_wipe_may()
            if not why and self.route == "local" and peer_agent(self.client_address, self.connection): why = "only you can turn this on or off, not an agent"
            return why

        def kb_fresh_left(self):
            """Seconds left before this sign-in is too old for a wipe: from outside, 15 minutes after the Access sign-in. None on the
            local route: its cookie is the secret and carries no time, so its age can't be told."""
            if self.route != "outside": return None
            iat = getattr(self, "full_iat", None)
            if not isinstance(iat, (int, float)) or isinstance(iat, bool): return 0
            return int(max(0, min(KB_FRESH_S, iat + KB_FRESH_S - time.time())))

        def kb_wipe_get(self, path):
            why = self.kb_wipe_may()
            if why: return self.deny(403, why)
            if path == "/api/kb/copies": return self.send(json.dumps({"copies": kb_copies(), "busy": KB_WIPE_LOCK.locked()}).encode(), "application/json")   # busy: one is running now, so the list isn't final (kbwipe.js waits)
            fresh = self.kb_fresh_left()
            plan = kb_wipe_plan(self.signin_key, issue=fresh != 0); plan["fresh_left"] = fresh
            if fresh == 0: plan["signin"] = True
            return self.send(json.dumps(plan).encode(), "application/json")

        def kb_wipe_post(self, path, d):
            """POST /api/kb/wipe {token, phrase, ticks} and /api/kb/putback {id, confirm}."""
            J = "application/json"
            why = self.kb_wipe_may()
            if why: return self.deny(403, why)
            by = "the person, from the dashboard" + (" (from outside)" if self.route == "outside" else " (from the tailnet)" if self.route == "tailnet" else "")
            ok = path == "/api/kb/wipe" and kb_take_token(d.get("token"), self.signin_key)   # used up whatever follows: a refused try shows the facts again
            if self.kb_fresh_left() == 0:   # put back too: from outside, both need a recent sign-in
                return self.send(json.dumps({"error": "this sign-in is more than 15 minutes old, so sign in again first", "signin": True}).encode(), J, status=403)
            if path == "/api/kb/wipe":
                if not ok: return self.deny(409, "the window was open for less than 15 seconds or more than 10 minutes, or was used already, so open it again")
                if d.get("phrase") != f"wipe {kb_wipe_name()}": return self.deny(400, "the typed words don't match")
                t = d.get("ticks")
                if not isinstance(t, dict) or set(t) != set(KB_TICKS) or any(t[k] is not True for k in KB_TICKS): return self.deny(400, "every box must be ticked")
            elif not isinstance(d.get("id"), str) or d.get("confirm") != f"put back {d['id']}": return self.deny(400, "the typed words don't match")
            if not KB_WIPE_LOCK.acquire(blocking=False): return self.deny(409, "a wipe or a put back is already running")
            try:
                STATE.mkdir(parents=True, exist_ok=True)
                with open(STATE / "kb-wipe.lock", "a") as lk:   # and across processes: a second dash, or a test's
                    try: fcntl.flock(lk, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    except OSError: return self.deny(409, "a wipe or a put back is already running")
                    kb_mend()   # a wipe the dash stopped in the middle of is settled first, so this one starts from records that are true
                    res = kb_wipe(by) if path == "/api/kb/wipe" else kb_put_back(d["id"], by)
            except ValueError as e: return self.deny(409, str(e))
            except OSError as e: return self.deny(409, f"couldn't take the lock for this ({e.strerror or e})")   # only the lock file can raise this: kb_wipe and kb_put_back raise ValueError before a move and nothing after one
            finally: KB_WIPE_LOCK.release()
            live_c.t = 0
            return self.send(json.dumps(res).encode(), J)

        def app_info(self):
            web = web_cfg() or {}
            info = {"route": self.route, "can": list(self.can), "app": self.route != "open", "brand": brand_view()}
            if self.route != "open": info.update(setup={**SETUP.get(), "starter": starter_up()}, secrets_on=self.secrets_on, settings=settings_brief())  # the starter heartbeat is one stat, so read it fresh: from the 20 s cache "isn't running" and "back" took ~35-43 s to show
            if self.route != "open" and "modules" in self.can: info["features"] = ["slack-door"]; info["slack_door"] = slack_door_view()  # Settings > Modules > slack-door "Set up" (POST /api/slack-door)
            if self.route in ("local", "tailnet"): info["phone_link"] = phone_qr(web)   # E122: the QR code in Settings › This device; not to an outside visitor, who may be a friend and needn't learn the other names
            if self.route != "open" and "logins" in self.can and orders_installed(): info["orders"] = True   # the Orders page (views/orders.js)
            if self.route != "open" and "files" in self.can and (HOME / "modules/library/writing.py").is_file(): info["writing"] = True   # the library module keeps the person's documents (writing_mod): without it "+" offers no Document
            if self.route != "open": info["pages"] = [{"label": p["label"], "href": p["href"]} for p in module_pages() if not p["can"] or p["can"] in self.can]   # modules' own pages (module_pages)
            if self.route != "open" and holder_hive(): info["demo"] = True; info["demo_set"] = demo_set()   # a demo Hive (projects/demo-hives): the app tells a guest the owner can read everything here (ui/demonote.js), and offers first messages for its modules (ui/firstjobs.js)
            if self.route != "open" and install_id(): info["install"] = install_id()   # the report module's install code, shown at the foot of Settings so the owner can match this Hive to its reports
            if self.route != "open": info["who"] = hashlib.sha256(f"{self.route}\n{self.email}".encode()).hexdigest()[:16]   # E207: tags the chats a phone keeps for offline reading; the copy goes when a different sign-in reads this device
            if self.route != "open": info["default_model"] = default_model(); info["voice"] = voice_ready(); info["phone"] = phone_ready() and "post" in self.can
            if self.route != "open" and isinstance(mids := (jload(HOME / "core" / "config.json", {}) or {}).get("model_ids"), dict): info["model_ids"] = {k: x for k, x in mids.items() if isinstance(x, str)}   # what opus, sonnet, ... are pinned to, so the model menu names the version that runs
            if self.route != "open" and "post" in self.can and word_shell(): info["word_shell"] = word_shell()
            if self.route != "open" and "post" in self.can and word_shell("word_card"): info["word_card"] = word_shell("word_card")   # root's approval card (k2992)
            if self.route != "open" and "post" in self.can and word_shell("word_composer"): info["word_composer"] = word_shell("word_composer")   # root's box drawn in place of the composer (k3014, ui/rootbox.js)
            if self.route != "open" and "post" in self.can and "files" in self.can and (self.route != "outside" or self.mode == "full"):
                ds = {x["page"]: n for n, x in doors().items() if door_for(n, self.route, self.email)}
                if ds: info["doors"] = ds   # project page -> door name: the preview relays that page's calls (preview/render.js)
            if self.full_signin() and {"files","config"} <= set(self.can) and (self.route == "local" or getattr(self,"own_site",False)): info["kb_wipe"] = True
            if self.mode: info.update(mode=self.mode, full_left=self.full_left)
            if self.signer: info["signer"] = self.signer
            if self.simple: info["simple"] = True
            if self.route == "local":
                out = web.get("outside") or {}
                acc = out.get("access") or {}
                info["outside"] = {"can": out.get("can", ["read"]), "hosts": out.get("hosts") or [], "team": acc.get("team", ""), "aud": acc.get("aud", ""),
                                   "emails": acc.get("emails") or [], "people": out.get("people") or {}, "caps": [c for c in CAPS if c != "secrets" or secrets_allowed(web)],
                                   "sites": out.get("sites") if isinstance(out.get("sites"), dict) else {}, "share_aud": acc.get("share_aud") or [], "share_base": share_base(web)}
            return info

        def do_GET(self):
            u = urlparse(self.path)
            q = parse_qs(u.query)
            shown = re.fullmatch(r"(.+?)(/light|/dark)?/?", u.path)   # a display page takes /light or /dark on the end
            display = bool(shown) and shown[1] in DISPLAY_PAGES
            page = u.path in ("/", "/index.html", "/login", "/new", "/new/", "/call", "/call/", "/piano", "/piano/", MCP_OAUTH_PATH) or display
            if (sm := SHARE_SUB.fullmatch(u.path)) and (sm[3] is None or sm[1] or sm[3] in ("/frame", "/ask")): return self.shared(sm[2], sm[3], bool(sm[1]), q)   # before admit: a share link opens for whom the link says, not the app's list
            if not self.admit(u.path, page=page): return
            if TEST_LOCK and test_session() and TEST_NO_GET.match(u.path): return self.test_no("this read does something or shows a secret")
            if page and is_visit(u.path, display, getattr(self, "mode", None), test_session()): note_visit()
            if u.path == "/api/proof":   # before sign-in on purpose: the asker has not sent the key yet, and learns nothing it could use as one
                n, w = (q.get("n") or [""])[0], web_cfg()
                if self.route != "local" or not w or not re.fullmatch(r"[A-Za-z0-9_-]{16,128}", n): return self.send_error(404)
                return self.send(proof_value(w, port, n).encode(), "text/plain; charset=utf-8")
            if u.path == MCP_OAUTH_PATH:   # E129: back from a connector's sign-in. No cookie comes on this hop (SameSite=Strict); the one-time state is the proof
                if self.route not in ("local", "open"): return self.send_error(403)
                ok, words = mcp_oauth_callback(q)
                page_ = ('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="2;url=/#settings">'
                         f'<title>Sign-in</title><body style="font:16px system-ui;margin:3em auto;max-width:34em;padding:0 1em"><p>{words.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")}</p><p><a href="/#settings">Back to Settings</a></p>')
                return self.send(page_.encode(), "text/html; charset=utf-8")
            m = APP_FILES.fullmatch(u.path)
            if m:
                f = (PIANO_PY.parent / "web" / m[1][6:]) if m[1].startswith("piano/") else UI_DIR / ("icons/hive.ico" if m[1] == "favicon.ico" else m[1])   # /favicon.ico: browsers ask for it on pages without an icon link (sign-in, raw files); E56c
                if not f.is_file() or f.is_symlink(): return self.send_error(404)
                return self.send(f.read_bytes(), UI_CT.get(f.suffix, "text/javascript; charset=utf-8"), cache="no-cache")
            if self.route != "open":  # the open dash never asks; its reads and switches stay as they were
                if u.path == "/login" or (page and not self.signed):
                    return self.send(LOGIN_PAGE.encode(), "text/html; charset=utf-8")
                if not self.signed: return self.deny(401, "sign in: run hive web")
                need = GET_CAP.get(u.path) or ("read" if u.path.startswith("/files/") else "post" if u.path.startswith("/api/phone/") else "files" if u.path.startswith(("/piano", "/api/piano/")) else None)
                if need and need not in self.can: return self.deny(403, f"this route doesn't allow {need}")
            if u.path in ("/api/kb/wipe", "/api/kb/copies"): return self.kb_wipe_get(u.path)
            if u.path.startswith("/api/phone/"): return self.phone(u)
            if u.path.startswith(("/piano", "/api/piano/")): return self.piano(u)
            if display and shown[1] == "/dual-screen":
                self.send_response(302); self.send_header("Location", "/dual-screen/1" + (shown[2] or "")); self.send_header("Content-Length", "0"); self.end_headers(); return
            if display:
                return self.send(zone_tag((UI_DIR / "display.html").read_bytes()), "text/html; charset=utf-8", framed_here=True)
            if u.path == "/new":  # index.html's links are relative, so it needs the slash
                self.send_response(302); self.send_header("Location", "/new/"); self.send_header("Content-Length", "0"); self.end_headers(); return
            if u.path == "/call":
                self.send_response(302); self.send_header("Location", "/call/"); self.send_header("Content-Length", "0"); self.end_headers(); return
            if u.path == "/call/":  # the one-tap call page for a phone's home screen (web/call.html)
                return self.send((UI_DIR / "call.html").read_bytes(), "text/html; charset=utf-8")
            if u.path in ("/", "/index.html", "/new/"):
                return self.send(index_html(), "text/html; charset=utf-8")
            m = re.fullmatch(r"(?:/new)?/((?:css|js)(?:/[a-zA-Z0-9_-]+)*/[a-zA-Z0-9_-]+\.(?:js|css))", u.path)
            if m:
                f = UI_DIR / m[1]
                if f.is_symlink() or not f.is_file(): return self.send_error(404)
                return self.send_static(f, UI_CT[f.suffix])
            m = re.fullmatch(r"(?:/new)?/(vendor(?:/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)+\.(?:js|css|woff2))", u.path)  # no segment starts with a dot, so no way up
            if m:
                f = UI_DIR / m[1]
                if f.is_symlink() or not f.is_file(): return self.send_error(404)
                return self.send(f.read_bytes(), UI_CT[f.suffix], cache="private, max-age=86400")  # Mermaid is 1.6 MB: fetched once a day, not per page
            off = int(q["from"][0]) if q.get("from", [""])[0].isdigit() else 0
            J = "application/json"
            if u.path == "/api/app":
                self.send(json.dumps(self.app_info(), default=str).encode(), J)
            elif u.path == "/api/brand/logo":
                self.send_logo()
            elif u.path in ("/api/target", "/api/inbox", "/api/away", "/api/config", "/api/modules", "/api/connectors", "/api/mcp-try", "/api/shops", "/api/voice", "/api/signin", "/api/plans", "/api/secrets", "/api/slack-door", "/api/settings", "/api/ntfy", "/api/webpush", "/api/update", "/api/signin-codex", "/api/buy", "/api/orders", "/api/accounts", "/api/design", "/api/shop-signin", "/api/shop-signin/frame", "/api/own-login", "/api/kb/home", "/api/kb/open", "/api/kb/search", "/api/kb/raw", "/api/kb/download", "/api/kb/map", "/api/kb/history", "/api/mail", "/api/export", "/api/project-job", "/api/project-job/file", "/api/cad/projects", "/api/cad/designs", "/api/cad/file", "/api/cad/thumb", "/api/cad/pcb", "/api/cad/state", "/api/cad/history", "/api/cad/sch", "/api/cad/svg", "/api/cad/checks", "/api/cad/glb", "/api/cad/model3d", "/api/cad/bin", "/api/cad/layout", "/api/cad/series", "/api/cad/diff", "/api/cad/gerbers", "/api/cad/gercheck") and self.route == "open":
                self.send_error(404)
            elif u.path == "/api/kb/home":
                self.send(json.dumps(kb_home()).encode(), J)
            elif u.path == "/api/kb/map":
                self.send(json.dumps(kb_map()).encode(), J)
            elif u.path == "/api/kb/history":
                try: v = kb_history()
                except OSError: return self.send_error(503)   # the page says it couldn't read the history and keeps trying
                self.send(json.dumps(v).encode(), J)
            elif u.path == "/api/call-chat":
                self.send(json.dumps(call_chat()).encode(), J)
            elif u.path == "/api/away":
                since = q.get("since", ["12h"])[0]
                v = core_json("away.py", "--json", "--since", since if re.fullmatch(r"\d{1,4}[hd]", since) else "12h", within=90)
                if v is None: return self.send_error(503)   # not "nothing happened": it couldn't be read
                self.send(json.dumps(v).encode(), J)
            elif u.path == "/api/progress":
                self.send(json.dumps(PROGRESS.get(), default=str).encode(), J)
            elif u.path == "/api/kb/search":
                self.send(json.dumps(kb_search(q.get("q", [""])[0], q.get("part", [None])[0])).encode(), J)
            elif u.path == "/api/kb/open":
                rel = q.get("path", [""])[0]; v = kb_open(rel) or kb_near(rel, q.get("in", []))   # in: folders the chat names, for a path an agent cut short
                if v is None: return self.deny(404, "that isn't here, or isn't shown")
                self.send(json.dumps(v).encode(), J)
            elif u.path == "/api/kb/raw":
                self.send_kb_raw(q.get("path", [""])[0], q.get("view") == ["1"], q.get("pdf", [None])[0])
            elif u.path in ("/api/files/list", "/api/files/get", "/api/files/zip"):   # the Files page: a full sign-in only, never a limited one (FILES-SHELL-CONTROL.md)
                if not self.full_signin(): return self.deny(403, "files are for a full sign-in")
                if u.path == "/api/files/zip":
                    rel = q.get("path", [""])[0].strip("/"); p = kb_path(rel)
                    if not rel or rel == "system" or not p or not p.is_dir(): return self.deny(403, "that isn't a folder shown here")
                    if q.get("check"):   # the page asks first (views/files.js): the caps, without scanning, so a refusal is said on the page
                        files, why, _ = files_zip_walk(rel)
                        return self.deny(413, why) if files is None else self.send(b'{"ok": true}', J)
                    code, why, f, size, name = files_zip(rel)
                    if code != 200: return self.deny(code, why)
                    try:
                        self.send_response(200)
                        self.send_header("Content-Type", "application/zip"); self.send_header("Content-Length", str(size))
                        self.send_header("Content-Disposition", f'attachment; filename="{name}"')
                        self.send_header("Content-Security-Policy", "sandbox; default-src 'none'"); self.send_header("X-Content-Type-Options", "nosniff")
                        self.send_header("Cache-Control", "no-store"); self.end_headers()
                        shutil.copyfileobj(f, self.wfile, 1024 * 1024)
                    finally: f.close()
                    return
                if u.path == "/api/files/list":
                    v = files_list(q.get("path", [""])[0])
                    if v is None: return self.deny(403, "that isn't shown here")
                    return self.send(json.dumps(v).encode(), J)
                code, why, fd, size, name, ct = files_get(q.get("path", [""])[0])
                if code != 200: return self.deny(code, why)
                if q.get("check"):   # the panel asks first (ui/preview.js), so a refusal is said there, not saved as the file
                    os.close(fd); return self.send(b'{"ok": true}', J)
                try:
                    self.send_response(200)
                    self.send_header("Content-Type", ct); self.send_header("Content-Length", str(size))
                    self.send_header("Content-Disposition", f'attachment; filename="{name}"')
                    self.send_header("Content-Security-Policy", "sandbox; default-src 'none'"); self.send_header("X-Content-Type-Options", "nosniff")
                    self.send_header("Cache-Control", "no-store"); self.end_headers()
                    # Exactly the size scanned, from the file scanned, each piece scanned again as it goes (with the windows' overlap), so a
                    # key written in since is never sent: on one, or on a file that shrank, the connection drops and the download fails.
                    off, tail = 0, b""
                    while off < size:
                        b = os.pread(fd, min(1024 * 1024, size - off), off)
                        if not b or files_hit(tail + b): self.close_connection = True; return
                        self.wfile.write(b); off += len(b); tail = (tail + b)[-FILES_LAP:]
                finally: os.close(fd)
            elif u.path == "/api/kb/download":   # an attachment a Markdown page links to (ui/markdown.js attach): redacted text, or a zip of a folder
                self.send_saved(kb_download(q.get("path", [""])[0]))
            elif u.path == "/api/mail":
                self.send(json.dumps(mail_view()).encode(), J)
            elif u.path in ("/api/outbox", "/api/outbox/file"):   # the Outbox page (outbox.py); never on the open dash
                if self.route == "open": return self.send_error(404)
                if u.path == "/api/outbox": return self.send(json.dumps(outbox_mod().view()).encode(), J)
                try: data, ct = outbox_mod().thumb(q.get("id", [""])[0], q.get("n", [""])[0])
                except ValueError as e: return self.deny(404, str(e))
                except (OSError, subprocess.SubprocessError): return self.deny(502, "the file can't be read")
                self.send(data, ct, cache="private, max-age=3600")
            elif u.path in ("/api/docs", "/api/docs/doc", "/api/docs/page"):   # Documents (docs.py): the library's PDFs with the person's notes
                try:
                    if u.path == "/api/docs": self.send(json.dumps(docs_mod().documents()).encode(), J)
                    elif u.path == "/api/docs/doc": self.send(json.dumps(docs_mod().doc(q.get("id", [""])[0], q.get("rev", [""])[0] or None)).encode(), J)
                    else: self.send(docs_mod().page_png(q.get("id", [""])[0], q.get("rev", [""])[0], q.get("p", ["1"])[0]), "image/png", cache="private, max-age=86400")
                except KeyError: return self.deny(404, "no such document")
                except ValueError as e: return self.deny(400, str(e))
                except (OSError, subprocess.SubprocessError) as e: return self.deny(502, str(e))
            elif u.path.startswith("/api/cad/"):   # KiCad boards and schematics in the side panel (cad.py, web/js/preview/cad.js): drawn by kicad-cli, read only
                if self.route == "open": return self.send_error(404)
                arg = lambda k: q.get(k, [""])[0]
                try:
                    if u.path in ("/api/cad/model3d", "/api/cad/thumb") and arg("file"):   # a file from a post, ?file=<post id>/<name>: a 3D one as one cached GLB, or the small picture of any
                        m = re.fullmatch(r"([0-9a-f]{12}|groups/[A-Za-z0-9_][A-Za-z0-9_-]*)/([A-Za-z0-9_][A-Za-z0-9_.-]*)", arg("file"))
                        f = HOME_FILES / m[1] / m[2] if m else None
                        if not f or f.is_symlink() or not f.is_file() or not f.resolve().is_relative_to(HOME_FILES.resolve()): return self.deny(404, "no such file")
                        if u.path == "/api/cad/thumb":
                            r = designlist_mod().thumb.get("", f, "", designlist_mod().D, cad_mod())   # KeyError when there is none to be had
                            return self.send(b"{}", J, 202) if r is None else self.send_kb_raw("", view=True, f=r, root=cad_mod().CACHE)
                        r = cad_mod().pcb_glb(f) if f.name.endswith(".kicad_pcb") else {**cad_mod().model3d(f), "marks": cad_mod().marks3d(f)}
                        return self.send(redact(json.dumps(r, separators=(",", ":"))).encode(), J)
                    if u.path in ("/api/cad/svg", "/api/cad/glb", "/api/cad/bin"):
                        f = cad_mod().cache_file(arg("key"), arg("f"))
                        if not f: return self.deny(404, "that drawing is gone; open the file again")
                        read = lambda p: kb_bytes(p, root=cad_mod().CACHE)
                        if "gzip" in self.headers.get("Accept-Encoding", "") and (z := cad_mod().packed_model(f, read)): self.send_drawing(z[0], "model/gltf-binary", packed=True); return z[1]()
                        return self.send_drawing(read(f), {".glb": "model/gltf-binary", ".bin": "application/octet-stream", ".webp": "image/webp"}.get(f.suffix, "image/svg+xml"))   # the key is the files' hash: a changed file gets a new one
                    r = designlist_mod().serve(u.path[9:], arg, kb_parts_ok, kb_path, cad_mod(), redact)   # a project's designs, or one design at any version
                    if r is None: return self.send(b"{}", J, 202)   # a small picture still being drawn: the page asks again
                    if isinstance(r, dict) and "save" in r: c = cad_mod().CACHE; return self.send_saved(kb_saved(r["save"], r["name"], c if r["save"].is_relative_to(c) else None, design=True))
                    if isinstance(r, dict) and "order" in r:
                        got = order_zip(r, cad_mod().CACHE)
                        if arg("save"): return self.send_saved(got)
                        r = {"ready": len(got[0])}   # asked first, so what is in the way is told on the page and not by the browser
                    if isinstance(r, Path) and r.suffix.lower() == ".svg":
                        c = cad_mod().CACHE; b = kb_bytes(r, CAD_SVG_MAX + 1, c if r.is_relative_to(c) else None)
                        if len(b) > CAD_SVG_MAX: raise ValueError("this drawing is over 8 MB, more than the page shows")
                        return self.send_drawing(redact(b.decode(errors="replace")).encode(), "image/svg+xml", "no-store")
                    if isinstance(r, Path): c = cad_mod().CACHE; return self.send_kb_raw("", view=True, pdfp=arg("pdf") or None, f=r, root=c if r.is_relative_to(c) else None)   # an older version and a small picture are made there
                    self.send(redact(json.dumps(r, separators=(",", ":"))).encode(), J)
                except KeyError as e: return self.deny(404, str(e.args[0]) if e.args else "no such revision")   # designs.Gone
                except FileNotFoundError as e: return self.deny(503, str(e))
                except ValueError as e: return self.deny(400, str(e))
                except (OSError, RuntimeError, subprocess.SubprocessError) as e: return self.deny(502, str(e)[:300])
            elif u.path.startswith("/api/write"):   # the person's own documents (writing.py, k3424): list, find, open, a version, a comparison, a built page
                if self.route == "open" or writing_mod() is None: return self.send_error(404)
                w, arg = writing_mod(), lambda k, dflt="": q.get(k, [dflt])[0]
                try:
                    if u.path == "/api/write": self.send(json.dumps(w.documents()).encode(), J)
                    elif u.path == "/api/write/find": self.send(json.dumps(w.find(arg("q"))).encode(), J)
                    elif u.path == "/api/write/open": self.send(json.dumps(write_open(arg("path"))).encode(), J)
                    elif u.path == "/api/write/version": self.send(json.dumps({"text": w.version_text(w.check_path(arg("path"))[0], int(arg("n", "0")))}).encode(), J)
                    elif u.path == "/api/write/compare": self.send(json.dumps(w.compare(arg("path"), int(arg("a", "0")), int(arg("b")) if arg("b") else None)).encode(), J)
                    elif u.path == "/api/write/page": self.send(w.page_png(arg("path"), arg("p", "1")), "image/png", cache="private, max-age=86400")
                    elif u.path == "/api/write/pdf": self.send(w.built_pdf(arg("path"))[0].read_bytes(), "application/pdf", cache="private, max-age=86400")
                    else: return self.send_error(404)
                except (KeyError, FileNotFoundError): return self.deny(404, "no such document or version")
                except ValueError as e: return self.deny(400, str(e))
                except (OSError, subprocess.SubprocessError) as e: return self.deny(502, str(e))
            elif u.path == "/api/plans":
                self.send(json.dumps(plans_view()).encode(), J)
            elif u.path == "/api/secrets":
                self.send(json.dumps(secrets_view()).encode(), J)
            elif u.path == "/api/slack-door":
                self.send(json.dumps(slack_door_view()).encode(), J)
            elif u.path == "/api/target":
                self.send(json.dumps(thread_target(q.get("thread", [""])[0])).encode(), J)
            elif u.path == "/api/inbox":
                n = q.get("limit", [""])[0]
                n, brief = min(int(n), 200) if n.isascii() and n.isdigit() and len(n) <= 4 and int(n) > 0 else 200, q.get("brief", [""])[0] == "1"
                view = inbox_view(n, brief=brief)
                if brief and self.route == "local": view = with_setup_note(view, n, self.headers.get("User-Agent"), EVENTS_OPEN[0] > 0)
                self.send(json.dumps(view).encode(), J)
            elif u.path == "/api/tip":
                self.send(json.dumps(tip_now()).encode(), J)
            elif u.path == "/api/recap":
                d = q.get("days", ["7"])[0]
                self.send(json.dumps(recap(int(d) if d.isdigit() else 7), default=str).encode(), J)
            elif u.path == "/api/told":
                if self.route == "open": return self.send_error(404)   # the open dash has no sign-in to ask for the right
                th = q.get("thread", [""])[0]
                if not re.fullmatch(r"[A-Za-z0-9][\w.-]{0,120}", th): return self.deny(400, "Which chat? Give ?thread=")
                v = told_now(th, q.get("rows", [""])[0][:80])
                if v is None: return self.send_error(503)
                self.send(json.dumps(v).encode(), J)
            elif u.path == "/api/apps":
                if self.apps_may(): return self.send(json.dumps({"have": False}).encode(), J)   # not theirs to see: said plainly, not as an error in every panel they open
                th = q.get("thread", [""])[0]
                if not APPS_CHAT.fullmatch(th): return self.deny(400, "Which chat? Give ?thread=")
                self.send(json.dumps(apps_view(th)).encode(), J)
            elif u.path == "/api/away-banner":
                self.send(json.dumps(away_now()).encode(), J)
            elif u.path == "/api/guide":
                if not (who := self.guide_who()): return self.send_error(404)
                try: self.send(json.dumps(guide_kept(who, q.get("key", [""])[0])).encode(), J)
                except ValueError as e: return self.deny(400, str(e))
            elif u.path == "/api/checklist":
                self.send(CHECKLIST.read_bytes() if CHECKLIST.exists() else b'{"items": []}', J)
            elif u.path == "/api/ntfy":
                self.send(json.dumps(PHONE.view()).encode(), J)
            elif u.path == "/api/webpush":
                if self.route == "outside" and self.mode != "full": return self.deny(403, "push is for a full sign-in")
                self.send(json.dumps(webpush_view()).encode(), J)
            elif u.path == "/api/config":
                self.send(json.dumps(config_view()).encode(), J)
            elif u.path == "/api/export":
                if not EXPORT_LOCK.acquire(blocking=False): return self.send(json.dumps({"error": "a download of your chats is already being made; try again in a minute"}).encode(), J, status=429)
                try: t = tempfile.TemporaryFile(dir=STATE); export_zip(t); n = t.tell(); t.seek(0)
                except BaseException: EXPORT_LOCK.release(); raise
                with t:
                    EXPORT_LOCK.release()
                    self.send_response(200)
                    self.send_header("Content-Type", "application/zip")
                    self.send_header("Content-Length", str(n))
                    self.send_header("Content-Disposition", f'attachment; filename="chats-{datetime.now().strftime("%Y-%m-%d")}.zip"')
                    self.send_header("Content-Security-Policy", "sandbox; default-src 'none'")
                    self.send_header("X-Content-Type-Options", "nosniff")
                    self.send_header("Cache-Control", "no-store")
                    self.end_headers()
                    shutil.copyfileobj(t, self.wfile)
            elif u.path in ("/api/project-job", "/api/project-job/file"):   # hive-app 7e2: a project export or import the page started
                try: j = proj_job(q.get("id", [""])[0])
                except KeyError: return self.deny(404, "that export or import is over; start it again")
                if u.path == "/api/project-job": return self.send(json.dumps(proj_view(j)).encode(), J)
                if j["do"] not in ("export", "logs") or j["state"] != "done": return self.deny(409, "that export isn't ready")
                try: f = os.fdopen(os.open(j["path"], os.O_RDONLY | os.O_NOFOLLOW), "rb")
                except OSError: return self.deny(404, "that export's zip is gone; export it again")
                with f:
                    self.send_response(200)
                    self.send_header("Content-Type", "application/zip")
                    self.send_header("Content-Length", str(os.fstat(f.fileno()).st_size))
                    self.send_header("Content-Disposition", f'attachment; filename="{j["file"]}"')   # NAME-YYYYmmdd-HHMMSS.zip, from projmove's safe name
                    self.send_header("Content-Security-Policy", "sandbox; default-src 'none'")
                    self.send_header("X-Content-Type-Options", "nosniff")
                    self.send_header("Cache-Control", "no-store")
                    self.end_headers()
                    shutil.copyfileobj(f, self.wfile)
            elif u.path == "/api/update":
                self.send(json.dumps(update_view()).encode(), J)
            elif u.path == "/api/modules":
                self.send(json.dumps(modules_view()).encode(), J)
            elif u.path == "/api/shops":   # read-only (shops.py): may start its own read-only sign-in checks in the background
                f = Path(__file__).resolve().with_name("shops.py")   # this machine's shops (integrations step F); the release leaves it out
                self.send(json.dumps(_shops().view() if f.exists() else {"rows": []}).encode(), J)
            elif u.path == "/api/connectors":   # read-only (CONNECTORS.md): there is no POST twin, and nothing here runs `conn`
                self.send(json.dumps(connectors_view(fresh=q.get("fresh") == ["1"], secrets="secrets" in self.can)).encode(), J)
            elif u.path == "/api/mcp-url":
                self.send(json.dumps(mcp_url_view()).encode(), J)
            elif u.path == "/api/mcp-try":   # names only: running a tool is the POST
                self.send(json.dumps(mcp_try_view(self.full_signin())).encode(), J)
            elif u.path == "/api/voice":
                self.send(json.dumps(voice_view()).encode(), J)
            elif u.path == "/api/phone-tailnet":   # E454: names the owner's devices, so only the machine's own signed-in page reads it
                if self.route != "local" or not self.signed: return self.send_error(403)
                self.send(json.dumps(on_host(tailnet_view(port, web_cfg() or {}))).encode(), J)
            elif u.path == "/api/share-funnel":   # E461: the same, for share links over Tailscale Funnel
                if self.route != "local" or not self.signed: return self.send_error(403)
                self.send(json.dumps(on_host(SHARE_DOOR.view())).encode(), J)
            elif u.path == "/api/signin":
                self.send(json.dumps(SIGNIN.view()).encode(), J)
            elif u.path == "/api/settings":
                self.send(json.dumps(settings_page()).encode(), J)
            elif u.path == "/api/design":
                self.send(json.dumps(DESIGN.view()).encode(), J)
            elif u.path in ("/api/shop-signin", "/api/shop-signin/frame"):   # the person's own app only (shop_person): an agent's curl must never see or drive it (warden 11241330fa1c)
                if not self.shop_person(): return self.deny(403, "signing in to a shop is only from your own app, signed in")
                if u.path == "/api/shop-signin": return self.send(json.dumps(SHOP.view()).encode(), J)
                after = int(q["after"][0]) if q.get("after", [""])[0].isdigit() else 0
                seq, img = SHOP.next_frame(after)   # waits up to 2 s for a newer screen: the page asks again as each answer comes
                return self.send(json.dumps({**SHOP.view(), "seq": seq, "img": base64.b64encode(img).decode() if img and seq > after else None}).encode(), J)
            elif u.path == "/api/own-login":   # what agents left in the owner's own Claude folder: the owner's app only, also before anyone may sign in to the factory
                if not self.shop_person(out=True): return self.deny(403, "this is only from your own app, signed in")
                self.send(json.dumps(own_login(look=True)).encode(), J)
            elif u.path == "/api/signin-codex":
                self.send(json.dumps(CODEX.view()).encode(), J)
            elif u.path == "/api/orders":
                v, may = orders_view(), self.shop_person(); own = may or self.shop_person(out=True)   # own: also where nobody may sign in, so the card says why (an old Hive: install a second one)
                setup = own_login()["step"] if own and not may else ""   # a new Hive: the card points to the steps in Settings
                self.send(json.dumps(self.may_off(order_files(CART.view(v, setup) if own else CART.told(v) if self.shop_told() else v))).encode(), J)
            elif u.path == "/api/orders/file":   # a file of a packed order, to order by hand: for whoever the card shows the order's files to, never an agent's own process
                own = self.shop_person(out=True)
                if not own and not self.shop_told(): return self.deny(403, "an order's files are only for your own app, signed in")
                name = q.get("file", [""])[0]; b, why = CART.file(q.get("id", [""])[0], q.get("pack", [""])[0], name, own)
                if b is None: return self.deny(409, why)
                self.send_response(200); self.send_header("Content-Type", "application/zip" if name.endswith(".zip") else "text/csv; charset=utf-8"); self.send_header("Content-Length", str(len(b)))
                self.send_header("Content-Disposition", f'attachment; filename="{name}"'); self.send_header("Content-Security-Policy", "sandbox; default-src 'none'")
                self.send_header("X-Content-Type-Options", "nosniff"); self.send_header("Cache-Control", "no-store"); self.end_headers(); self.wfile.write(b)
            elif u.path == "/api/buy":   # Settings > Buying; the phrase and link only to the person's own signed-in app (warden 112409231096)
                self.send(json.dumps({**LINKIN.view(show=self.buy_person()), "shop_here": self.shop_person(), "shop_kept": self.shop_person(out=True) and CART.kept(),
                                      "shop_own": own_login()["step"] if self.shop_person(out=True) else ""}).encode(), J)
            elif u.path == "/api/accounts":
                self.send(json.dumps(accounts_view()).encode(), J)
            elif u.path == "/api/live":
                lv = {**agents_for(live_c.soon(20) if q.get("first") else live_c.get(), self.route != "outside" or self.mode == "full"), "web": web_c.get()}
                if self.route != "open": lv["starter"] = starter_up()  # read every 1.5 s with the rest: a stop or restart shows in ~2 s, not at /api/app's next 15 s read
                self.send(json.dumps(lv, default=str).encode(), J)
            elif u.path == "/api/events":   # dash-rethink 5b: the page's one stream (event_stream above); a full house answers 503 and the page polls as before
                with EVENTS_LOCK:
                    if EVENTS_OPEN[0] >= EVENTS_MAX: return self.deny(503, "too many open streams; the page polls instead")
                    EVENTS_OPEN[0] += 1
                # Packed as it goes, each message flushed at once: agents at work move live every second, 140 KB unpacked each time (some 20 MB a
                # minute to a phone, 2026-12-24). Not from outside: the tunnel's edge may hold a packed stream back.
                gz = self.route != "outside" and "gzip" in self.headers.get("Accept-Encoding", "")
                try: self.send(packed_stream(self.event_stream(q)) if gz else self.event_stream(q), "text/event-stream", gzipped=gz)
                except (BrokenPipeError, ConnectionResetError, TimeoutError): pass   # the tab closed or went to sleep
                finally:
                    with EVENTS_LOCK: EVENTS_OPEN[0] -= 1
            elif u.path == "/api/drafts":   # E11b: polled every 0.1 s (E11d) by an open thread awaiting its reply, so the first words show without the 1.5 s live poll
                self.send(json.dumps(drafts_in((q.get("thread") or [""])[0], (q.get("steps") or [""])[0] == "1") if self.route != "outside" or self.mode == "full" else []).encode(), J)
            elif u.path == "/api/jobs":
                self.send(json.dumps(jobs_for(jobs_c.get(), self.route != "outside" or self.mode == "full"), default=str).encode(), J)
            elif u.path == "/api/machine-usage":   # totals only: no names of people, agents or commands
                self.send(json.dumps(machine_c.get((q.get("span") or [""])[0], machine_c["day"]).get()).encode(), J)
            elif u.path == "/api/machines":
                v = machines_c.get(); self.send(json.dumps(v if self.route != "outside" or self.mode == "full" else MACHINES.limited(v)).encode(), J)
            elif u.path == "/api/old-parts":   # what of the board and the log a browser may keep (old_parts); it asks for the ones it lacks by ?part=<tag>
                num = lambda k: int(v) if (v := (q.get(k) or [""])[0]).isdigit() else 0
                self.send(json.dumps({"board": old_parts(BOARD, num("board"), q.get("short") == ["1"]), "log": old_parts(LOG, num("log"), q.get("short") == ["1"], True)}).encode(), J)
            elif u.path in ("/api/old-text", "/api/old-words"):   # core/oldtext.js. old-text: the whole text of a chat's old posts, or of up to 200 by id: the page has only their start
                ids = [i for i in (q.get("ids") or [""])[0].split(",") if re.fullmatch(r"[0-9a-f]{12}", i)][:200]; th = (q.get("thread") or [None])[0]
                ws = [w[:200] for w in q.get("w") or [] if len(w.strip()) > 1][:40]   # old-words: words of a search: the ids of old posts with each in the text the page doesn't have
                try: got = (old_words(BOARD, ws) if ws else {}) if u.path == "/api/old-words" else old_words(BOARD, thread=th, ids=ids) if th or ids else {}
                except OSError: return self.send_error(503)
                self.send(json.dumps(got, ensure_ascii=False).encode("utf-8", "replace"), J)
            elif u.path in ("/api/board", "/api/log"):
                num = lambda k: int(v) if (v := (q.get(k) or [""])[0]).isdigit() else None
                gz = "gzip" in self.headers.get("Accept-Encoding", "")
                if (tag := (q.get("part") or [""])[0]) and gz:
                    body = old_part(BOARD if u.path == "/api/board" else LOG, off, num("upto") or 0, tag) if OLD_TAG.fullmatch(tag) else None
                    return self.send(body, J, gzipped=True) if body else self.deny(409, "that part has changed")
                self.send(tail_json(BOARD if u.path == "/api/board" else LOG, off, num("last") or 0, num("upto"), gz), J, gzipped=gz)
            elif u.path == "/api/goals":
                if _goals_moved(): goals_c.t = 0
                self.send(json.dumps(goals_c.get()).encode(), J)
            elif u.path == "/api/box-sent":   # the root box's send, by its number: the post it became (ui/rootbox.js opens a new conversation there)
                seq = (q.get("seq") or [""])[0]
                self.send(json.dumps(box_sent(seq) if re.fullmatch(r"[0-9]{1,12}", seq) else {}).encode(), J)
            elif u.path == "/api/approvals":
                self.send(json.dumps(approvals_list()).encode(), J)
            elif u.path == "/api/feedback-drafts":
                self.send(json.dumps(feedback_drafts_list()).encode(), J)
            elif u.path == "/api/delivered":
                self.send(json.dumps(deliv_c.get()).encode(), J)
            elif u.path == "/api/signed":
                self.send(json.dumps(signed_marks()).encode(), J)
            elif u.path == "/api/usage":
                self.send(json.dumps(usage_since(usage_c.get(), q)).encode(), J)
            elif u.path == "/api/work-tiers":
                try: self.send(json.dumps(work_tiers()).encode(), J)
                except (ValueError, OSError, subprocess.SubprocessError) as e: self.deny(502, str(e))
            elif u.path == "/api/agent-costs":
                self.send(json.dumps(agent_costs.view()).encode(), J)
            elif u.path == "/api/subagents":   # ?running=1: only the running ones, for the counts every page shows (the whole week is ~0.5 MB)
                v = subagents_c.view()
                if self.route == "outside" and self.mode != "full":   # the project as on a job's row (jobs_for); a cloud session's link, its plan and the folder it was sent from are the owner's too
                    v = {**v, "rows": [{k: x for k, x in r.items() if k not in ("project", "url", "login") and not (k == "cwd" and r.get("kind") == "cloud")} for r in v["rows"]]}
                if (q.get("running") or [""])[0] == "1": v = {**v, "rows": [r for r in v["rows"] if r.get("state") == "running"], "day": subagents_day(v["rows"])}
                self.send(json.dumps(v).encode(), J)
            elif u.path == "/api/share-preview":
                try: self.send(json.dumps(share_preview((q.get("thread") or [""])[0])).encode(), J)
                except KeyError: self.send_error(404)
                except ValueError as e: self.send(json.dumps({"why": str(e)}).encode(), J)   # a chat that may never be shared: the dialog says why
            elif u.path == "/api/share-links":
                th_q = (q.get("thread") or [None])[0]
                if not th_q: th_q = None if "config" in self.can else ""   # E377: every link at once (Settings) is the full sign-in's; another gets the links made outside a chat
                self.send(json.dumps({"links": SHARE_LINKS.links(HOME, th_q), "never": SHARE_LINKS.NEVER if th_q and SHARE_LINKS.private(HOME, th_q) else None, "live": live_share_on() and "full" == getattr(self, "mode", "full"), "page_model": page_model_on(),
                                            "base": share_base(web_cfg()) if self.route in ("local", "tailnet") else None,
                                            "base_anyone": SHARE_DOOR.address() if self.route in ("local", "tailnet") else None}).encode(), J)   # live: the dialog offers a live chat link; base (E375): the address links work on, not told to an outside visitor (the dialog uses the address they came by)
            elif u.path == "/api/sheets":
                self.send(json.dumps({"sheets": SHEETS.list()}).encode(), J)
            elif u.path == "/api/thread-names":
                self.send(json.dumps(thread_names()).encode(), J)
            elif u.path == "/api/thread-meta":
                self.send(json.dumps({**thread_meta(), "~over": over_asks(), "~opened": opened_at()}).encode(), J)   # neither "~" name is a thread's: the page takes them off (store.js loadThreadMeta)
            elif u.path == "/api/shown":
                self.send(json.dumps(shown_now()).encode(), J)
            elif u.path == "/api/thread-find":
                try:
                    self.send(json.dumps(thread_find().find((q.get("q") or [""])[0])).encode(), J)
                except Exception as e: self.send(json.dumps({"error": str(e)[:200]}).encode(), J)
            elif u.path == "/api/thread-shown":
                try: self.send(json.dumps(thread_shown((q.get("thread") or [""])[0])).encode(), J)
                except ValueError as e: self.send(json.dumps({"error": str(e)}).encode(), J)
            elif u.path == "/api/thread-status":
                self.send(json.dumps(thread_status()).encode(), J)
            elif u.path == "/api/foci":
                self.send(foci_c.get(), J)
            elif u.path == "/api/agent-status":
                self.send(json.dumps(agent_status()).encode(), J)
            elif u.path == "/api/ran":   # everyday E42: ?ids=A,B (with &at=T1,T2 as hints): the code each post's run ran, by post id
                ids, ats = q.get("ids", [""])[0].split(",")[:40], q.get("at", [""])[0].split(",")
                full = self.route != "outside" or self.mode == "full"
                hint = lambda i: float(ats[i]) if i < len(ats) and re.fullmatch(r"\d+(\.\d+)?", ats[i]) else None
                self.send(json.dumps({x: ran_for(x, at=hint(i)) if full else {"steps": []} for i, x in enumerate(ids) if x}).encode(), J)
            elif u.path == "/api/agent-work":
                self.send(json.dumps(agent_work(q.get("name", [""])[0], self.route != "outside" or self.mode == "full")).encode(), J)
            elif u.path == "/api/agent-input":
                self.send(json.dumps(agent_input(q.get("name", [""])[0], self.route != "outside" or self.mode == "full", turn=q.get("turn", [None])[0])).encode(), J)
            elif u.path == "/api/agent-diff":
                self.send(json.dumps(agent_diff(q.get("name", [""])[0], q.get("path", [""])[0], self.route != "outside" or self.mode == "full")).encode(), J)
            elif u.path == "/api/ledger":
                g = lambda k, d="": q.get(k, [d])[0]
                num = lambda k: float(g(k)) if re.fullmatch(r"\d+(\.\d+)?", g(k)) else None
                self.send(json.dumps(steps.query(g("agent"), g("thread"), g("kind"), g("q")[:200], num("before"), num("since"),
                                                 int(num("limit") or 300), self.route != "outside" or self.mode == "full")).encode(), J)
            elif u.path == "/api/agent":
                self.send(json.dumps(feed_for(agent_feed(q.get("name", [""])[0]), self.route != "outside" or self.mode == "full")).encode(), J)
            elif u.path == "/api/projects":
                self.send(json.dumps(proj_c.get(), default=str).encode(), J)
            elif u.path == "/json":
                self.send(json.dumps(agents_for(snapshot(), self.route != "outside" or self.mode == "full"), default=str).encode(), J)
            elif u.path.startswith("/files/"):
                self.send_file(u.path, view=parse_qs(u.query).get("view") == ["1"], pdfp=parse_qs(u.query).get("pdf", [None])[0])
            else:
                self.send_error(404)

        def do_POST(self):
            """The person's switches. Access guards the public name; the custom header makes a cross-site form or fetch fail
            (a browser would need a preflight, and there's no OPTIONS here), so another site can't drive it from his browser."""
            u = urlparse(self.path)
            try: n = int(self.headers.get("Content-Length") or 0)
            except ValueError: n = -1
            locked = TEST_LOCK and self.mark_test()
            if locked and (why := test_path_refusal(u.path, "to" in parse_qs(u.query, keep_blank_values=True))): return self.test_no(why)
            if (sm := SHARE_SUB.fullmatch(u.path)) and sm[1] and sm[3] == "/api/post": return self.shared(sm[2], sm[3], True, None, post=True)   # a live chat link's guest writing: its own door, not the app's list
            if (sm := SHARE_SUB.fullmatch(u.path)) and sm[3] == "/ask": return self.shared(sm[2], sm[3], bool(sm[1]), None, post=True)   # E379: a shared page's question; shared() refuses it at /s/
            if not self.admit(u.path): return
            if u.path == "/share-in":   # a phone share the app's worker didn't catch (E118): open a new conversation, take nothing from the form
                self.send_response(303); self.send_header("Location", "/#comms/~new"); self.send_header("Content-Length", "0"); self.end_headers(); return
            if self.headers.get("X-Hive-Dash") != "1": return self.send_error(403)
            if u.path == "/login":
                if self.route != "local" or not 0 < n < 1024: return self.send_error(403)
                web = web_cfg()
                try: given = str(json.loads(self.rfile.read(n)).get("secret", ""))
                except (ValueError, AttributeError): return self.send_error(400)
                if not hmac.compare_digest(given.encode(), str(web["secret"]).encode()): return self.deny(401, "wrong secret")
                return self.send(b'{"ok":true}', "application/json", cookie=f"{cookie_name(port)}={session_value(web)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000")
            if u.path == "/api/pin":   # the desktop app's one-time pin link, relayed to root's pinner (core dist/hive_pin.py); the MAC in it is what counts, not this relay
                if self.route != "local" or not 0 < n <= 2048: return self.send_error(403)
                try:
                    q = json.loads(self.rfile.read(n))
                    if q.get("op") == "id": return self.send(json.dumps(pin_hive_id()).encode(), "application/json")
                    fields = PIN_OPS[q["op"]] if "op" in q else ("hive", "key", "mac")   # an unknown op is a KeyError
                    req = {k: q[k] for k in fields if k != "name" or k in q}   # a missing field is a KeyError; a device name is optional
                    if not all(re.fullmatch(PIN_FIELD[k], v) for k, v in req.items()): raise ValueError
                    if "op" in q: req = {"op": q["op"], **req}
                except (ValueError, TypeError, KeyError, AttributeError): return self.send_error(400)
                try:
                    with socket.create_connection(("127.0.0.1", int(os.environ.get("HIVE_PIN_PORT") or 857)), timeout=5) as c:   # the port only the tests change
                        c.sendall(json.dumps(req).encode() + b"\n"); got = c.makefile("rb").readline(65536)
                    out = json.loads(got); assert isinstance(out, dict) and isinstance(out.get("ok"), bool)
                except (OSError, ValueError, AssertionError): out = {"ok": False, "why": "this machine's pinner didn't answer (it comes with sudo ./install.sh)"}
                return self.send(json.dumps(out).encode(), "application/json")
            if self.route != "open" and not self.signed: return self.deny(401, "sign in: run hive web")
            if u.path in LOCAL_ONLY:
                if self.route != "local": return self.send_error(403)
            else:
                need = POST_CAP.get(u.path) or ("post" if u.path.startswith("/api/phone/") else "files" if u.path.startswith("/api/piano/") else None)
                if not need or need not in self.can: return self.send_error(403)
            if u.path.startswith("/api/phone/"): return self.phone(u, n)
            if u.path.startswith("/api/piano/"): return self.piano(u, n)
            if u.path == "/api/upload":
                # ?to=projects/<path> (the Files page, hive files put): the file lands in that Projects folder, not in incoming; a full
                # sign-in only, and the place is checked before each piece is written, so a refusal writes nothing (files_put_dest).
                q = parse_qs(u.query); to = q.get("to", [None])[0]; rep = q.get("replace") == ["1"]; once = q.get("once", [""])[0]
                if to is not None:
                    if not self.full_signin() or "files" not in self.can: return self.deny(403, "uploads into Projects are for a full sign-in")   # the files capability, like every Files route (review 9)
                    done = files_landed(once, to)   # a retry of an upload that landed: its row again
                    if done: return self.send(json.dumps(done).encode(), "application/json")
                    try: files_put_dest(to, q.get("name", ["file"])[0], rep)
                    except FilesNo as e: return self.deny(e.code, str(e))
                    except OSError as e: return self.deny(400, str(e))
                def landed(v):
                    if self.session_ended():   # the sign-in went while the file came in: the file goes too
                        shutil.rmtree(INCOMING / (v.get("id") or v["ref"].split("/")[0]), ignore_errors=True); return FilesNo(401, SIGNED_OUT)
                    if to is None or "ref" not in v: return v
                    try: return files_put_land(v["ref"], to, rep, once)
                    except FilesNo as e: return e
            if u.path == "/api/upload" and "total" in q:   # a big file in pieces
                if not (0 < n <= MAX_CHUNK or n == 0 and q.get("total") == ["0"]): return self.deny(413, "a piece can be up to 64 MB")
                try: v = landed(save_chunk(q.get("name", ["file"])[0], q.get("id", [""])[0], int(q["off"][0]), int(q["total"][0]), n, self.rfile))
                except (ValueError, OSError, KeyError, IndexError) as e: return self.deny(400, str(e))
                return self.deny(v.code, str(v)) if isinstance(v, FilesNo) else self.send(json.dumps(v).encode(), "application/json")
            if u.path == "/api/upload":
                if not 0 < n <= MAX_FILE: return self.deny(413, "a file can be up to 100 MB")
                try: v = landed(save_upload(q.get("name", ["file"])[0], n, self.rfile))
                except (ValueError, OSError) as e: return self.deny(400, str(e))
                return self.deny(v.code, str(v)) if isinstance(v, FilesNo) else self.send(json.dumps(v).encode(), "application/json")
            if u.path == "/api/brand/logo":
                if not 0 < n <= LOGO_MAX: return self.deny(413, "a logo can be up to 2 MB")
                img = self.rfile.read(n)
                if self.session_ended(): return self.deny(401, SIGNED_OUT)
                try: return self.send(json.dumps(set_logo(img)).encode(), "application/json")
                except (ValueError, OSError) as e: return self.deny(400, str(e))
            if not 0 < n < ({"/api/post": 2**20, "/api/feedback": 2**20, "/api/issue-link": 2**16, "/api/plan": 2**19, "/api/kb/save": 2**20, "/api/write": 2**21, "/api/secret": 2**18, "/api/door": 2**18, "/api/focus": 2**15, "/api/mcp-try": 2**17, "/api/cad/notes": 2**17, "/api/share-link": 2**21, "/api/share-update": 2**21, "/api/share-page-build": 2**21, "/api/share-funnel": 2**15, "/api/guide": 2**18}.get(u.path) or (4096 if self.route != "open" else 1024)): return self.send_error(403)
            try: d = json.loads(self.rfile.read(n))
            except ValueError: return self.send_error(400)
            if not isinstance(d, dict): return self.send_error(400)
            if self.session_ended(): return self.deny(401, SIGNED_OUT)
            if locked and (why := test_refusal(u.path, d)) is not None: return self.test_no(why) if why else self.send(b'{"ok":true}', "application/json")
            num = lambda v: v is None or (isinstance(v, (int, float)) and not isinstance(v, bool))
            J = "application/json"
            if u.path == "/api/door":   # a page in the preview's locked frame reaching its own local service; the owner's full sign-in only
                if not ((self.route == "outside" and self.mode == "full") or (self.route == "local" and self.signed)): return self.deny(403, "a door is for a full sign-in")
                if isinstance(d.get("door"), str) and d["door"] in doors() and not door_for(d["door"], self.route, self.email): return self.deny(403, "this door is for its owner's sign-in")
                try: return self.send(door_call(d.get("door"), d.get("path"), d.get("body")), J)
                except KeyError: return self.send_error(404)
                except (ValueError, OSError) as e: return self.deny(502, str(e))
            if u.path == "/api/buy":   # Settings > Buying (modules/buy). Nothing here approves a buy: the Link app is the only go.
                if not self.buy_person(): return self.deny(403, "Link sign-in and the delivery details work only from your own signed-in app, through Cloudflare or Tailscale, in full mode")
                try:
                    do = d.get("do")
                    if do == "signin": res = LINKIN.start()
                    elif do == "cancel": res = LINKIN.cancel()
                    elif do == "signout": res = LINKIN.signout()
                    elif do == "contact": res = LINKIN.contact(d.get("contact") if isinstance(d.get("contact"), dict) else {})
                    elif do == "contact_clear": res = LINKIN.contact({}, clear=True)
                    elif do == "renew": res = LINKIN.renew(d.get("id"))   # Ask Link again on a lapsed card: a new prompt, same cart; nothing approved here
                    else: raise ValueError("do: signin, cancel, signout, contact, contact_clear or renew")
                except ValueError as e: return self.deny(400, str(e))
                return self.send(json.dumps(res).encode(), J)
            if u.path == "/api/kb/save":   # the file preview's Edit tab (web/js/preview/edit.js): a note or project text file, written back
                try: return self.send(json.dumps(kb_save(d.get("path"), d.get("text"), d.get("version"), self.signer)).encode(), J)
                except KeyError: return self.deny(404, "that isn't here, or isn't shown")
                except ValueError as e: return self.deny(409 if str(e).startswith("this file changed") else 400, str(e))
                except OSError as e: return self.deny(500, "couldn't write the file: " + (e.strerror or "error"))
            if u.path == "/api/outbox":   # Reject and Auto off act at once; Approve and Auto on open root's card, never this route
                if self.route == "open": return self.send_error(404)
                try: return self.send(json.dumps(outbox_mod().act(d)).encode(), J)
                except ValueError as e: return self.deny(400, str(e))
                except (OSError, subprocess.SubprocessError): return self.deny(502, "hive-out couldn't run")
            if u.path == "/api/write":
                if self.route == "open" or writing_mod() is None: return self.send_error(404)
                try: return self.send(json.dumps(write_do(d)).encode(), J)
                except KeyError: return self.deny(404, "no such document or version")
                except ValueError as e:
                    if hasattr(e, "disk"): return self.send(json.dumps({"error": str(e), "disk": e.disk, "base": writing_mod()._sha(e.disk)}).encode(), J, status=409)
                    return self.deny(400, str(e))
                except TypeError as e: return self.deny(400, str(e))
                except (OSError, subprocess.SubprocessError) as e: return self.deny(502, str(e))
            if u.path == "/api/cad/notes":   # comments pinned to parts in the CAD viewer (cad.notes_do): ~/kb/cad-notes
                if d.get("do", "list") != "list" and not self.full_signin(): return self.deny(403, "comments are for a full sign-in to write")   # they are kept as the person's own words, which agents act on
                try: return self.send(redact(json.dumps(cad_notes(d))).encode(), J)
                except KeyError as e: return self.deny(404, str(e))
                except cad_mod().EditedMeanwhile as e: return self.deny(409, str(e))
                except (ValueError, TypeError) as e: return self.deny(400, str(e))
                except OSError as e: return self.deny(502, str(e))
            if u.path == "/api/docs/notes":
                try: return self.send(json.dumps(docs_mod().notes_do(d)).encode(), J)
                except KeyError as e: return self.deny(404, str(e))
                except (ValueError, TypeError) as e: return self.deny(400, str(e))
                except OSError as e: return self.deny(502, str(e))
            if u.path == "/api/work-tiers":
                try: return self.send(json.dumps(work_tier_change(d)).encode(), J)
                except ValueError as e: return self.deny(400, str(e))
                except (OSError, subprocess.SubprocessError) as e: return self.deny(502, str(e))
            if u.path == "/api/away-dismiss": return self.send(json.dumps(away_dismiss()).encode(), J)
            if u.path == "/api/tip-dismiss":
                try: return self.send(json.dumps(tip_dismiss(d)).encode(), J)
                except ValueError as e: return self.deny(400, str(e))
            if u.path == "/api/project-job":
                try: return self.send(json.dumps(proj_start(d)).encode(), J)
                except ValueError as e: return self.deny(409 if "already" in str(e) else 400, str(e))
            if u.path == "/api/apps":
                if why := self.apps_may(): return self.deny(403, why)
                try: return self.send(json.dumps(apps_set(d)).encode(), J)
                except ValueError as e: return self.deny(400, str(e))
                except OSError as e: return self.deny(502, str(e))
            if u.path in ("/api/share-build", "/api/share-page-build"):
                try: return self.send(json.dumps((share_page_build if u.path == "/api/share-page-build" else share_build)(d)).encode(), J)
                except KeyError: return self.send_error(404)
                except ValueError as e: return self.deny(400, str(e))
            if u.path in ("/api/share-link", "/api/share-unlink", "/api/share-update"):   # only the app's own person makes, remakes or ends a link: the main profile or a site in
                if self.route == "outside" and not self.own_site: return self.deny(403, "links are made from the owner's own sign-in")
                if u.path == "/api/share-update" or d.get("all") is True:   # E377: Settings' Turn off all and Update link are the full sign-in's, as Settings is
                    if "config" not in self.can: return self.deny(403, "only a full sign-in turns every link off or updates one")
                if u.path == "/api/share-unlink":   # E377: {"all": true} from Settings turns every link off
                    if d.get("all") is True: return self.send(json.dumps({"off": SHARE_LINKS.off_all(HOME)}).encode(), J)
                    return self.send(json.dumps({"off": SHARE_LINKS.off(HOME, d.get("id"))}).encode(), J)
                if u.path == "/api/share-update":
                    try:
                        r = share_update(d)
                        return self.send(json.dumps(r).encode(), J) if r else self.send_error(404)
                    except KeyError: return self.send_error(404)
                    except ValueError as e: return self.deny(400, str(e))
                if d.get("kind") not in ("people", "chat") and "config" not in self.can and SHARE_DOOR.is_on():   # E461: it would open from the internet at once
                    return self.deny(403, "links for anyone open from the internet on this app, so they're made from a full sign-in")
                if d.get("kind") == "chat" and "config" not in self.can: return self.deny(403, "a live chat link is made from a full sign-in")
                try: return self.send(json.dumps(share_link(d, self.signer or self.route)).encode(), J)
                except KeyError: return self.send_error(404)
                except ValueError as e: return self.deny(400, str(e))
            if u.path in ("/api/post", "/api/side-ask", "/api/thread-meta", "/api/shown", "/api/loadtime", "/api/inklog", "/api/page-error", "/api/opened", "/api/checklist", "/api/guide", "/api/focus", "/api/feedback", "/api/feedback-draft-done", "/api/issue-link", "/api/update", "/api/inbox-read", "/api/ntfy", "/api/webpush", "/api/agent-model", "/api/agent-effort", "/api/config", "/api/default-model", "/api/starter", "/api/module", "/api/voice", "/api/signin", "/api/signin/code", "/api/signin/cancel", "/api/access", "/api/phone-tailnet", "/api/share-funnel", "/api/plan", "/api/secret", "/api/settings", "/api/share-copy", "/api/share-pack", "/api/draft", "/api/import", "/api/mcp-url", "/api/mcp-try", "/api/signin-codex", "/api/account-key", "/api/design", "/api/shop-signin", "/api/own-login", "/api/orders/cart", "/api/orders/off", "/api/brand", "/api/slack-door"):
                ended = {}
                try:
                    if u.path == "/api/post" and isinstance(d.get("page"), dict): res = page_edit_post(d.get("page"), d.get("thread"), limited="config" not in self.can)
                    elif u.path == "/api/post" and stale_word(d.get("text"), d.get("plain_word"), word_shell("word_card")): raise ValueError(STALE_WORD)
                    elif u.path == "/api/post": res = post_once(d.get("uid"), f"{self.signer}|{'config' in self.can}", lambda k: person_post(d.get("text"), d.get("thread"), d.get("reply_to"), d.get("files"), signer=self.signer, limited="config" not in self.can, simple=d.get("simple") is True, model=d.get("model"), effort=d.get("effort"), sig=d.get("sig"), interrupt=d.get("interrupt") is True, edit_of=d.get("edit_of"), retry_of=d.get("retry_of"), files_from=d.get("files_from"), focus=d.get("focus"), track=d.get("track"), send=k))
                    elif u.path == "/api/side-ask": res = side_ask(d.get("q"), signer=self.signer, limited="config" not in self.can)
                    elif u.path == "/api/thread-meta": res = set_thread_meta(d)
                    elif u.path == "/api/shown": res = dismiss_shown(d)
                    elif u.path == "/api/loadtime":
                        res = record_loadtime(d, self.route)
                        if self.full_signin() and "Headless" not in (self.headers.get("User-Agent") or ""): note_zone(d.get("zone"))   # the owner's own browser: no guest's, no agent's
                    elif u.path == "/api/inklog": res = record_inklog(d, self.route)
                    elif u.path == "/api/page-error": res = record_page_error(d, self.route, self.headers.get("User-Agent") or "")
                    elif u.path == "/api/opened": res = record_opened(d, self.route)
                    elif u.path == "/api/checklist": res = checklist_do(d)
                    elif u.path == "/api/guide":
                        if not (who := self.guide_who()): return self.deny(403, "this app can't tell who is asking")
                        res = guide_kept(who, d.get("key"), None if TEST_LOCK and "Headless" in (self.headers.get("User-Agent") or "") else d.get("kept") or {})   # an agent's browser on the live app writes nothing for the person
                    elif u.path == "/api/focus": res = focus_do(d, full="config" in self.can, driven="Headless" in (self.headers.get("User-Agent") or ""))
                    elif u.path == "/api/feedback": res = send_feedback(d)
                    elif u.path == "/api/feedback-draft-done": res = feedback_draft_done(d)
                    elif u.path == "/api/issue-link": res = issue_link(d)
                    elif u.path == "/api/update": res = update_do(d.get("do"))
                    elif u.path == "/api/plan": res = save_plan(d.get("name"), d.get("text"), d.get("version"), bool(d.get("start")), self.signer)
                    elif u.path == "/api/secret": res = set_secret(d.get("name"), d.get("value"), self.signer, delete=bool(d.get("delete")))
                    elif u.path == "/api/agent-model": res = set_agent_model(d.get("name"), d.get("model"))
                    elif u.path == "/api/agent-effort": res = set_agent_effort(d.get("name"), d.get("effort"), d.get("restart") is True, signer=self.signer, limited="config" not in self.can)
                    elif u.path == "/api/inbox-read": res = {"marked": mark_read(None if d.get("all") else [str(i) for i in d.get("ids") or []])}
                    elif u.path == "/api/ntfy": res = phone_do(d.get("do"), self.headers)
                    elif u.path == "/api/webpush":
                        if self.route == "outside" and self.mode != "full": return self.deny(403, "push is for a full sign-in")
                        res = webpush_do(d, self.headers, self.route == "tailnet")
                    elif u.path == "/api/config": res = set_config(d)
                    elif u.path == "/api/default-model": res = set_default_model(d.get("model"), self.signer)
                    elif u.path == "/api/brand": res = set_brand(d)
                    elif u.path == "/api/starter": starter_do(d.get("do")); SETUP.t = 0; res = {"ok": True}
                    elif u.path == "/api/module": res = {"said": module_do(d.get("do"), d.get("name"), d.get("skill"), d)}
                    elif u.path == "/api/voice":
                        if d.get("do") != "retry": raise ValueError("do: retry")
                        res = voice_retry()
                    elif u.path == "/api/slack-door": res = slack_door_disconnect(self.signer) if d.get("do") == "disconnect" else slack_door_connect(d, self.signer)
                    elif u.path == "/api/signin": res = SIGNIN.start(d.get("name"), bool(d.get("console")), d.get("year") is True)
                    elif u.path == "/api/signin/code": SIGNIN.code(d.get("code")); res = {"ok": True}
                    elif u.path == "/api/signin/cancel": SIGNIN.cancel(); res = {"ok": True}
                    elif u.path == "/api/settings": res = set_settings(d, ended)
                    elif u.path == "/api/import": res = do_import(d)
                    elif u.path == "/api/mcp-url": res = mcp_oauth_start(d.get("name"), self.headers.get("Host")) if d.get("do") == "signin" else mcp_url_do(d)
                    elif u.path == "/api/mcp-try":   # runs a connected tool's code with the person's arguments: their full sign-in only
                        if not self.full_signin(): return self.deny(403, "trying a tool needs a full sign-in")
                        res = mcp_try(d)
                    elif u.path == "/api/share-copy": res = share_copy()
                    elif u.path == "/api/share-pack": res = share_pack()
                    elif u.path == "/api/draft": res = draft_do(d)
                    elif u.path == "/api/design": res = DESIGN.act(d)
                    elif u.path == "/api/shop-signin":
                        if not self.shop_person(): return self.deny(403, "signing in to a shop is only from your own app, signed in")
                        res = SHOP.act(d)
                    elif u.path == "/api/own-login":
                        if not self.shop_person(out=True): return self.deny(403, "this is only from your own app, signed in")
                        res = own_login_do(d)
                    elif u.path == "/api/orders/cart":
                        if not self.shop_person(out=d.get("do") == "signout"): return self.deny(403, "filling the cart is only from your own app, signed in")
                        res = CART.act(d)
                    elif u.path == "/api/orders/off":
                        if not self.order_person(): return self.deny(403, "taking an order off is only from your own app, signed in")
                        res = CART.off(d)
                    elif u.path == "/api/signin-codex":
                        if d.get("cancel"): res = CODEX.cancel()
                        elif isinstance(d.get("remove"), str): res = CODEX.remove(d["remove"])
                        else: res = CODEX.start(login=d.get("login") if isinstance(d.get("login"), str) else None, add=d.get("add") is True)
                    elif u.path == "/api/account-key" and not self.secrets_on: return self.deny(403, "secrets are off on this name")
                    elif u.path == "/api/account-key": res = set_account_key(d)
                    elif u.path == "/api/phone-tailnet": res = on_host(set_tailnet(d, port))
                    elif u.path == "/api/share-funnel": res = on_host(SHARE_DOOR.turn(d))
                    else:
                        if not set_access(d): raise ValueError("that isn't a valid access setting")
                        res = {"ok": True}
                except (ValueError, subprocess.SubprocessError) as e: return self.deny(400, str(e))
                live_c.t = usage_c.t = 0
                # Turning the sandbox off ended every session (going_bare). The browser that did it goes on, if its session was good up to the
                # moment this very request replaced the secret: one that was ended while this request was under way gets nothing
                fresh = ended.get("now") and ended.get("was") and self.route == "local" and has_session(self.headers.get("cookie"), {"secret": ended["was"]}, port)
                return self.send(json.dumps(res).encode(), J, cookie=f"{cookie_name(port)}={session_value({'secret': ended['now']})}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000" if fresh else None)
            if u.path == "/api/approval":  # like kill: this user's own connection, same origin
                if not may_kill(os.getuid() if self.client_address[0] == "unix" else peer_uid(self.client_address, self.connection)) or self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin":
                    return self.send_error(403)
                try: res = approval_answer(d)
                except ValueError as e: return self.deny(400, str(e))
                return self.send(json.dumps(res).encode(), "application/json")
            if u.path in ("/api/kb/wipe", "/api/kb/putback"): return self.kb_wipe_post(u.path, d)
            if u.path == "/api/kill":  # the one switch that can't be undone: more checks than the others
                if not may_kill(os.getuid() if self.client_address[0] == "unix" else peer_uid(self.client_address, self.connection)) or self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin":
                    return self.send_error(403)
                if d.get("confirm") != d.get("name"): return self.send_error(400)  # the code the person typed
                with KILL_LOCK:
                    r = run_to_kill(d.get("name"))
                    if not r: return self.send_error(409)  # not a running agent: nothing is touched
                    res = kill_run(r)
                live_c.t = usage_c.t = 0
                return self.send(json.dumps(res).encode(), "application/json")
            if u.path == "/api/login-pause":
                if not isinstance(d.get("paused"), bool): return self.send_error(400)
                try:
                    if not set_paused(d.get("name"), d["paused"]): return self.send_error(404)
                except ValueError as e: return self.deny(409, str(e))
            elif u.path == "/api/login-order":   # {"mode": "even" | "order", "order": [login names, first used first]}
                o = d.get("order")
                if d.get("mode") not in ("even", "order") or not isinstance(o, list) or not o or not all(isinstance(n, str) for n in o) or len(set(o)) < len(o): return self.send_error(400)
                if not set_login_order(d["mode"], o): return self.send_error(404)
            elif u.path == "/api/provider-limit":
                if not set_provider_line(d.get("name"), d.get("key"), d.get("value")): return self.send_error(400)
            elif u.path == "/api/login-limit":
                d2 = {k: d[k] for k in ("weekly", "five_hour") if k in d}
                if not d2 or not all(num(v) for v in d2.values()): return self.send_error(400)
                try:
                    if not set_limits(d.get("name"), d2): return self.send_error(404)
                except ValueError as e: return self.deny(409, str(e))
            else:
                if d.get("tier") not in (None, "tier1", "tier2", "held", "other"): return self.send_error(400)
                if not set_tier(d.get("thread"), d.get("tier")): return self.send_error(400)
            live_c.t = usage_c.t = 0  # show it on the next poll
            self.send(b'{"ok":true}', "application/json")

        def log_message(self, *a): pass
        def log_error(self, fmt, *a):  # keep 5xx and timeouts in the journal, so a failed page load leaves a trace; 4xx refusals stay quiet
            if a and isinstance(a[0], int) and a[0] < 500: return
            try: sys.stderr.write("hive-dash error %s %s: %s\n" % (self.address_string(), getattr(self, "path", "?")[:120], fmt % a)); sys.stderr.flush()
            except Exception: pass

    threading.Thread(target=live_usage, daemon=True).start()
    threading.Thread(target=record_usage, daemon=True).start()
    threading.Thread(target=MACHINE_USAGE.record, args=(gpu_c.get,), daemon=True, name="machine-usage").start()
    threading.Thread(target=provider_status, daemon=True).start()
    steps.busy = True; threading.Thread(target=steps.refresh, daemon=True).start()  # read the session logs now, so the first History open after a restart isn't the cold one
    threading.Thread(target=steps.rester, daemon=True, name="history-rest").start()
    def warm_progress():  # warm the Progress page's cache (progress.py takes tens of seconds); after the Steps scan, so the two don't fight over the page cache under the service's memory cap
        for _ in range(300):
            if not steps.busy: break
            time.sleep(1)
        PROGRESS.get()
    if v := progress_kept(): PROGRESS.v, PROGRESS.t = v, 1   # shown at once after a restart, while the first read runs
    threading.Thread(target=warm_progress, daemon=True).start()
    foci_c.start()   # the last run's list of projects, shown at once after a restart
    threading.Thread(target=proj_c.get, daemon=True).start()
    threading.Thread(target=mcp_oauth_loop, daemon=True).start()  # E129: signed-in connectors get a fresh token before theirs ends
    threading.Thread(target=SETUP.get, daemon=True).start()  # so the first page after a restart doesn't pay for it
    threading.Thread(target=kb_mend_start, daemon=True).start()  # a wipe this dash was stopped in the middle of: its record and its line on the board
    class TcpSrv(ThreadingHTTPServer):
        request_queue_size = 256  # the default is 5: a page load's burst of ~120 module reads through a tunnel to this port overflowed it, and cloudflared got EOF for them (H4, 2026-12-03, k3946)
    global SHARE_DOOR
    cfg = web_cfg() or {}
    SHARE_DOOR = SHARE_FUNNEL.Door(port, port == int(cfg.get("port") or 8077), web_cfg, lambda v: write_web(share_funnel=v.get("share_funnel")), lambda p: ts_get(p), SHARE_LINKS, HOME, lambda: app_sockets(web_cfg()))
    srv = quiet_hangups(TcpSrv(("127.0.0.1", port), H))  # loopback only: never opens the machine
    srv.daemon_threads = True
    cfg = web_cfg() or {}; sock = (cfg.get("outside") or {}).get("socket")
    if port == int(cfg.get("port") or 8077): threading.Thread(target=voice_resume, daemon=True).start()  # a voice build the machine went down on
    if port == int(cfg.get("port") or 8077): threading.Thread(target=subagents_c.watch, daemon=True, name="helper-watch").start()   # a test copy on another port reads what this one notes
    # Only on this install's own port. A test copy on another port shares the home and so the config: it would take the tunnel's socket and leave it dead when it stopped (2026-11-03).
    if sock and port == int(cfg.get("port") or 8077): threading.Thread(target=serve_socket(Path(sock).expanduser(), H).serve_forever, daemon=True).start()
    tsock = (cfg.get("outside") or {}).get("tunnel_socket")
    if sock and tsock and port == int(cfg.get("port") or 8077):  # only beside outside.socket, so TCP stays refused to outside names
        try: threading.Thread(target=serve_tunnel_socket(tsock, H).serve_forever, daemon=True).start()
        except (OSError, ValueError) as e: print(f"hive-dash: outside.tunnel_socket not served: {e}", flush=True)
    threading.Thread(target=SHARE_DOOR.run, daemon=True, name="share-door-watch").start()   # E461: takes its port only if web.json says so, and only in the app itself
    print(f"hive-dash on http://127.0.0.1:{port}/  (from elsewhere: ssh -L {port}:localhost:{port} <this-machine>)", flush=True)
    srv.serve_forever()


def main(argv):
    if "-h" in argv or "--help" in argv: print(__doc__); return
    if argv and argv[0] == "sync-accounts":  # `hive setup`'s Finish: the same as the app's, so a Codex login made in a terminal reaches the starter
        if not SETTINGS.is_file(): print("This Hive has no settings file, so accounts are set by hand in core/config.json."); return
        sync_accounts(); return
    if argv and argv[0] == "serve":
        sys.setswitchinterval(.001)   # a thread waits up to this long for its turn, at every file it looks at: with Python's own 5 ms, two boards being read held every other answer up
        port = int(argv[argv.index("--port") + 1]) if "--port" in argv else int((web_cfg() or {}).get("port") or 8077)
        return serve(port)
    if "--json" in argv: print(json.dumps(snapshot(), default=str, indent=1)); return
    if "--watch" in argv:
        i = argv.index("--watch")
        n = float(argv[i + 1]) if len(argv) > i + 1 else 5
        try:
            while True:
                w = os.get_terminal_size().columns if sys.stdout.isatty() else 110
                sys.stdout.write("\033[H\033[2J" + text(snapshot(), w) + "\n"); sys.stdout.flush()
                time.sleep(n)
        except KeyboardInterrupt: return
    w = os.get_terminal_size().columns if sys.stdout.isatty() else 110
    print(text(snapshot(), w))


if __name__ == "__main__":
    main(sys.argv[1:])
