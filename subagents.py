#!/usr/bin/env python3
"""hive subagents: the helpers the Hive's agents started inside their own harness, which the board never sees.

Claude Code writes each Agent-tool helper to <login>/projects/<dir>/<session>/subagents/agent-<id>.jsonl, with a
.meta.json beside it (type, description, model, foreground or background, finished). Codex (multi_agent on) records
each spawned thread in ~/.codex/state_5.sqlite: thread_spawn_edges links parent to child, threads holds the child.
Sessions map to Hive agent names through the start lines in ~/log.jsonl (a Codex run's thread id is the
thread.started line of its stream file). Cloud sessions are the rows `hive cloud` keeps. A claude -p or codex exec leaves no such
file, so the dash runs Watch, which notes each one while it lives.
Asked for by the person, thread 111919537629 (2026-11-20)."""
import argparse, datetime as dt, fcntl, glob, heapq, importlib.util, json, os, re, sqlite3, subprocess, sys, time
from pathlib import Path

HOME = Path.home()
LIVE = 180  # an unfinished helper whose file moved in the last 3 min counts as running
LIVE_OWNED = 900  # or in the last 15 min while its owner's run is still alive: a helper inside a long Bash call or test writes nothing meanwhile
CODEX_OPEN = {"open", "running", "pending", "active"}  # thread_spawn_edges.status of a child still going; "closed" (and anything else) is done


def _cost():
    try:
        spec = importlib.util.spec_from_file_location("h2cost", HOME / "modules" / "cost" / "cost.py")
        cm = importlib.util.module_from_spec(spec); spec.loader.exec_module(cm); return cm
    except Exception: return None


STARTS = {}   # the run log as far as starts() has read it: path, file, how far, the bytes just before there, and the lines found

def starts():
    """session id -> the latest start line (name, thread, harness, out, login). A second call in one process reads on from the first: the dash asks at every page load, and the whole log took 0.13 s of its one lock."""
    p = HOME / "log.jsonl"
    try:
        with p.open("rb") as fh:
            st = os.fstat(fh.fileno()); file = (str(p), st.st_dev, st.st_ino); was = STARTS.get("was"); at, out = 0, {}
            if was and was[0] == file and was[1] <= st.st_size:   # the same file, only longer: the bytes before the place say so too
                fh.seek(was[1] - len(was[2]))
                if fh.read(len(was[2])) == was[2]: at, out = was[1], dict(was[3])
            fh.seek(at); end = at
            def take(line, into):
                if b'"start"' not in line: return
                try: e = json.loads(line.decode(errors="replace"))
                except ValueError: return
                if isinstance(e, dict) and e.get("event") == "start" and e.get("session"): into[e["session"]] = e
            part = b""
            for line in fh:   # line by line: the log is 35 MB
                if not line.endswith(b"\n"): part = line; break
                take(line, out); end += len(line)
            if end > at: fh.seek(max(0, end - 200)); STARTS["was"] = (file, end, fh.read(min(200, end)), dict(out))
            take(part, out)   # a last line without its end: read, and read again next time
            return out
    except OSError: return {}


def chats(logins):
    """Every chat folder of these logins (<login>/projects/<dir>/<session>). Looked up once for the helpers and the workflows: two globs walked 30,000 names twice."""
    out = []
    def inside(d):
        try:
            with os.scandir(d) as it: return [e.path for e in it if not e.name.startswith(".") and e.is_dir()]
        except OSError: return []
    for login in logins:
        for d in inside(os.path.join(login, "projects")): out += inside(d)
    return out


def files_in(dirs, sub, head, tail):
    for d in dirs:
        try: names = os.listdir(d + "/" + sub)
        except OSError: continue
        for n in names:
            if n.startswith(head) and n.endswith(tail): yield f"{d}/{sub}/{n}"


def alive():
    """Session ids (and Codex out files) of the Hive runs still running: ~/run/<name>.json whose pid is up."""
    out = set()
    for f in (HOME / "run").glob("*.json"):
        try: r = json.loads(f.read_text())
        except (OSError, ValueError): continue
        try: os.kill(int(r["pid"]), 0)
        except (KeyError, TypeError, ValueError, OSError): continue
        out.update(x for x in (r.get("session"), r.get("out")) if x)
    return out


def settle(h, up, now=None):
    """A row's state once its owner is known: a helper that went quiet but whose owner still runs is running, up to LIVE_OWNED."""
    if h["state"] != "stopped" or not up: return h
    return {**h, "state": "running"} if (now or time.time()) - (h.get("moved") or 0) < LIVE_OWNED else h


def codex_thread(out_file):
    try:
        with open(out_file, errors="replace") as f:
            for i, line in enumerate(f):
                if '"thread.started"' in line: return json.loads(line).get("thread_id")
                if i > 20: break
    except (OSError, ValueError): pass
    return None


def drop_cache(fh):
    """Read once, then the memo holds the row: drop the file's page cache, which would otherwise be charged to the dashboard's
    memory cgroup (a week of helper transcripts kept it at its 2G cap, a54ea's review 2026-11-25)."""
    try: os.posix_fadvise(fh.fileno(), 0, 0, os.POSIX_FADV_DONTNEED)
    except (OSError, AttributeError, ValueError): pass


def tilde(d): return "~" + d[len(str(HOME)):] if d and (d == str(HOME) or d.startswith(str(HOME) + "/")) else d


def iso(ts): return dt.datetime.fromtimestamp(ts, dt.timezone.utc).isoformat(timespec="seconds")


def claude_helpers(since, cm, memo=None, dirs=None):
    """memo: a dict kept between calls (the dashboard's) so a helper file is read again only when it changed. dirs: chats(), if the caller has it."""
    if dirs is None: dirs = chats(cm.logins() if cm else [str(HOME / ".claude")])
    for f in files_in(dirs, "subagents", "agent-", ".jsonl"):
        try: st = os.stat(f); mt = st.st_mtime
        except OSError: continue
        if mt < since: continue
        key = (mt, st.st_size, os.path.getmtime(f[:-6] + ".meta.json") if os.path.exists(f[:-6] + ".meta.json") else 0)
        hit = memo.get(f) if memo is not None else None
        if hit and hit[0] == key:
            r = hit[1]; yield {**r, "state": "done" if r["state"] == "done" else "running" if time.time() - mt < LIVE else "stopped", "moved": mt}; continue
        try: meta = json.loads(Path(f[:-6] + ".meta.json").read_text())
        except (OSError, ValueError): meta = {}
        first = last = cwd = sess = None; msgs = {}; tools = 0
        try:
            with open(f, errors="replace") as fh:
                for line in fh:
                    try: e = json.loads(line)
                    except ValueError: continue
                    ts = e.get("timestamp")
                    if ts: first = first or ts; last = ts
                    cwd = e.get("cwd") or cwd; sess = e.get("sessionId") or sess
                    m = e.get("message") or {}
                    if e.get("type") == "assistant" and m.get("usage"):
                        msgs[m.get("id") or len(msgs)] = (m.get("model"), m["usage"])
                        tools += sum(1 for c in m.get("content") or [] if isinstance(c, dict) and c.get("type") == "tool_use")
                drop_cache(fh)
        except OSError: continue
        usd = sum(cm.price(mo, u) for mo, u in msgs.values()) if cm else None
        out_tok = sum((u.get("output_tokens") or 0) for _, u in msgs.values())
        fin = meta.get("finished")
        state = "done" if fin else "running" if time.time() - mt < LIVE else "stopped"
        r = {"harness": "claude-code", "kind": "subagent", "id": Path(f).stem[6:],
             "session": sess or Path(f).parent.parent.name,   # the chat it ran in last: once that has moved, the file is in both chats' folders (chat_split.helpers)
             "parent": meta.get("parentAgentId"), "type": meta.get("agentType"), "desc": meta.get("description", ""),
             "model": meta.get("pickedEffortModel") or meta.get("model"), "mode": meta.get("requestShape"),
             "depth": meta.get("spawnDepth"), "start": first, "end": last, "state": state, "calls": len(msgs),
             "tools": tools, "out_tokens": out_tok, "usd": usd, "file": f, "moved": mt, "meta_at": key[2]}
        r["cwd"] = tilde(cwd)   # the folder it worked in last: the dashboard tells its project from it
        if memo is not None: memo[f] = (key, r)
        yield r


def codex_helpers(since, codex_home=HOME / ".codex"):
    db = codex_home / "state_5.sqlite"
    if not db.exists(): return
    try:
        c = sqlite3.connect(f"file:{db}?mode=ro", uri=True, timeout=5)
        c.row_factory = sqlite3.Row
        rows = c.execute("""select e.parent_thread_id p, e.status st, t.* from thread_spawn_edges e
                            join threads t on t.id = e.child_thread_id where t.updated_at >= ?""", (int(since),)).fetchall()
    except sqlite3.Error as ex:
        print(f"(Codex state unreadable: {ex})", file=sys.stderr); return
    for r in rows:
        k = r.keys()
        ms = lambda col, sec: (r[col] / 1000 if col in k and r[col] else r[sec])
        moved = ms("updated_at_ms", "updated_at") or 0
        state = "done" if str(r["st"] or "").lower() not in CODEX_OPEN else "running" if time.time() - moved < LIVE else "stopped"
        yield {"harness": "codex", "kind": "subagent", "thread": r["p"], "id": r["id"], "parent": None,
               "type": (r["agent_role"] if "agent_role" in k else None) or (r["agent_nickname"] if "agent_nickname" in k else None),
               "desc": r["title"] or (r["first_user_message"] if "first_user_message" in k else "") or "",
               "model": r["model"] if "model" in k else None, "mode": None, "depth": None,
               "start": iso(ms("created_at_ms", "created_at")), "end": iso(ms("updated_at_ms", "updated_at")),
               "state": state, "calls": None, "tools": None, "out_tokens": r["tokens_used"], "usd": None,
               "file": r["rollout_path"], "moved": moved, "cwd": tilde(r["cwd"]) if "cwd" in k else None}


SUBCMD_SKIP = {"auth", "login", "logout", "update", "upgrade", "doctor", "mcp", "mcp-server", "config", "setup-token", "install", "completion",
               "migrate-installer", "plugin", "plugins", "features", "sandbox", "apply", "debug", "help", "cloud", "proto", "generate-ts"}
NOT_A_PROGRAM = {"bash", "sh", "dash", "zsh", "timeout", "heavy", "nice", "ionice", "env", "flock", "su", "sudo", "setsid", "stdbuf", "systemd-run",
                 "xargs", "script", "unbuffer", "time", "nohup"}  # wrappers a process tree passes through on its way to the program that started a claude


def _proc(pid):
    """(ppid, start ticks, argv, uid) of one /proc entry, or None if it went or isn't readable."""
    try:
        with open(f"/proc/{pid}/stat") as f: st = f.read()
        rest = st[st.rindex(")") + 2:].split()
        argv = [a for a in Path(f"/proc/{pid}/cmdline").read_bytes().decode(errors="replace").split("\0")]
        while argv and argv[-1] == "": argv.pop()
        return int(rest[1]), int(rest[19]), argv, os.stat(f"/proc/{pid}").st_uid
    except (OSError, ValueError, IndexError): return None


def _which(argv):
    """'claude' or 'codex' for a claude or codex harness process (node wrappers too); None for anything else."""
    if not argv: return None
    b = os.path.basename(argv[0])
    if b in ("claude", "codex"): return b
    if b in ("node", "bun", "nodejs") and len(argv) > 1:
        s = argv[1]
        if "claude-code" in s and s.endswith(".js") or os.path.basename(s) == "claude": return "claude"
        if os.path.basename(s) in ("codex", "codex.js") or "/@openai/codex/" in s: return "codex"
    return None


def _args(argv):
    """argv after the program (and after node's script)."""
    return argv[2:] if os.path.basename(argv[0]) in ("node", "bun", "nodejs") else argv[1:]


def _kind(which, args):
    """What sort of agentic process it is ('claude -p', 'codex exec', ...), or None for a quick non-agentic call (auth, --version, mcp)."""
    if any(a in ("--version", "-v", "--help", "-h", "-V") for a in args[:2]): return None
    first = next((a for a in args if not a.startswith("-")), None)
    if which == "claude":
        if first in SUBCMD_SKIP or any(a.split("=")[0] in ("--cloud", "--environment") for a in args): return None   # hands a job to a cloud session, which has its own row
        return "claude -p" if ("-p" in args or "--print" in args) else "claude session"
    sub = args[0] if args and not args[0].startswith("-") else None
    if sub in SUBCMD_SKIP or (sub and sub not in ("exec", "e", "app-server", "resume")): return None
    return {"exec": "codex exec", "e": "codex exec", "app-server": "codex app-server", "resume": "codex resume"}.get(sub, "codex session")


def _opt(args, *names):
    for i, a in enumerate(args):
        for n in names:
            if a == n and i + 1 < len(args): return args[i + 1]
            if a.startswith(n + "="): return a[len(n) + 1:]
    return None


VALUED = {"--model", "-m", "--append-system-prompt", "--system-prompt", "--permission-mode", "--output-format", "--input-format", "--tools",
          "--allowedTools", "--allowed-tools", "--disallowedTools", "--setting-sources", "--settings", "--mcp-config", "--resume", "-r",
          "--session-id", "--max-turns", "--max-budget-usd", "--effort", "--add-dir", "--agents", "--fallback-model", "-c", "--config",
          "-C", "--cd", "-s", "--sandbox", "-a", "--ask-for-approval", "-i", "--image", "--profile", "-p", "--output-last-message", "-o"}


def _prompt(which, args):
    """The task it was given: claude's -p value or last bare word, codex exec's prompt; first line, cut short. '' when on stdin."""
    if which == "claude":
        v = _opt(args, "-p", "--print")
        if v and not v.startswith("-"): return v.strip().split("\n")[0][:240]
    bare, skip = [], False
    for a in args:
        if skip: skip = False; continue
        if a.startswith("-"):
            skip = a in VALUED and not (which == "claude" and a == "-p"); continue
        bare.append(a)
    if which == "codex" and bare and bare[0] in ("exec", "e", "app-server", "resume"): bare = bare[1:]
    return bare[-1].strip().split("\n")[0][:240] if bare else ""


def _unit(pid):
    """The systemd unit a process runs in (hive-starter, tmux, a login shell), from its cgroup."""
    try: cg = Path(f"/proc/{pid}/cgroup").read_text().strip().split("\n")[-1].rsplit("/", 1)[-1]
    except OSError: return None
    if cg.startswith("tmux-spawn-"): return "tmux"
    if cg.startswith("session-") and cg.endswith(".scope"): return "a login shell"
    if cg.startswith("run-") and cg.endswith(".scope"): return "systemd-run"
    return cg.removesuffix(".service").removesuffix(".scope") or None


SHELLS, JS = {"bash", "sh", "dash", "zsh"}, {"node", "bun", "nodejs", "uv", "deno"}
TAKES_A_WORD = {"-W", "-X", "-o", "-O", "-r", "-C", "--require", "--import", "--loader", "--rcfile", "--init-file"}


def _program(argv):
    """A readable name for a non-agentic ancestor: the script a python/node/bash runs, or the program itself.
    None for a wrapper (bash -c, timeout, heavy) the tree only passes through. Code given on the command line (bash -lc, python3 -c,
    node -e), and anything else that doesn't look like a file or a module, is never the name: it can hold a key."""
    if not argv: return None
    b = os.path.basename(argv[0]).lstrip("-")            # a login shell calls itself -bash
    if b in SHELLS or b in JS or b.startswith("python"):
        code = r"-$|-[a-zA-Z]*[cs]" if b in SHELLS else r"-$|-(-eval|-print|[ep])" if b in JS else r"-$|-[a-zA-Z]*c"
        skip = False
        for a in argv[1:]:
            if skip: skip = False
            elif re.match(code, a): break                # what follows is code, or the words given to code on stdin
            elif a.startswith("-"): skip = a in TAKES_A_WORD or b in SHELLS and a[-1] in "oO"   # bash -eo pipefail
            elif not (b in JS and a in ("run", "x", "tool")):
                if re.fullmatch(r"[\w.+@~/-]*[\w.+@~-]", a): return os.path.basename(a)
                break
        return None if b in SHELLS else b
    if b in NOT_A_PROGRAM or b.startswith("systemd"): return None
    return b


def _tmux(pane):
    """The tmux session a process runs in, by the pane it hangs under (pane: that child of the tmux server). All sessions share one
    server, whose own command line only names the first of them, so tmux is asked."""
    try:
        env = Path(f"/proc/{pane}/environ").read_bytes().decode(errors="replace").split("\0")
        sock = next((x[5:].rsplit(",", 2)[0] for x in env if x.startswith("TMUX=")), "")
        out = subprocess.run(["tmux", *(["-S", sock] if sock else []), "list-panes", "-a", "-F", "#{pane_pid} #{session_name}"],
                             capture_output=True, text=True, errors="replace", timeout=2).stdout
    except (OSError, subprocess.SubprocessError): return "tmux"
    return next((f"tmux session {l.partition(' ')[2]}" for l in out.splitlines() if l.partition(" ")[0] == str(pane)), "tmux")


def processes(runs=None, now=None):
    """Every claude or codex process of this user that is not itself an Hive agent's run: a `claude -p` or `codex exec` an agent ran from
    its shell, a script's model call (the grader, the Slack titler, the phone brain), the starter's warm agent, a session someone opened in
    tmux. Each says who started it: the agent whose run it sits under (agent), or else the program and unit it came from (by); and via, the
    script it was started from (grade.py), None when that agent, or another claude or codex, ran it from its own shell.
    runs: pid -> run dict (default ~/run/*.json). Asked for by the person, thread 111919537629 (2026-11-20): "show all alive agentic processes"."""
    now = now or time.time()
    if runs is None:
        runs = {}
        for f in (HOME / "run").glob("*.json"):
            try: r = json.loads(f.read_text()); runs[int(r["pid"])] = r
            except (OSError, ValueError, KeyError, TypeError): pass
    me = os.getuid()
    procs = {}
    for d in os.listdir("/proc"):
        if d.isdigit() and (p := _proc(int(d))) and p[3] == me: procs[int(d)] = p
    try: boot = float(next(l for l in open("/proc/stat") if l.startswith("btime")).split()[1])
    except (OSError, StopIteration, ValueError): boot = 0
    tick = os.sysconf("SC_CLK_TCK") if hasattr(os, "sysconf") else 100
    agentic = {}
    for pid, (ppid, _, argv, _) in procs.items():
        w = _which(argv)
        if not w or not (k := _kind(w, _args(argv))): continue
        par = procs.get(ppid)
        if par and _which(par[2]) == w and _args(par[2]) == _args(argv): continue   # the native binary under its node wrapper: one process
        agentic[pid] = (w, k)
    out = []
    for pid, (w, k) in agentic.items():
        if pid in runs: continue                         # an agent's own run: on the board already
        ppid, start, argv, _ = procs[pid]
        agent = thread = None; prog = via = None; anc = []; a, hops, below = ppid, 0, pid
        while a and a in procs and hops < 64:
            if a in runs:
                if a not in agentic:                         # a run whose pid is a wrapper: its first claude/codex below is the run itself
                    if not anc: anc = None
                    else: anc.pop()
                agent, thread = runs[a].get("name"), runs[a].get("thread"); break
            if a in agentic: anc.append(a)
            elif prog is None:
                prog = _tmux(below) if os.path.basename((procs[a][2] or [""])[0]) == "tmux" else _program(procs[a][2])
                if not anc: via = prog                       # found before any other claude or codex: the script this one was started from
            below, a, hops = a, procs[a][0], hops + 1
        if anc is None: continue                             # this process is that run
        if not agent:                                        # its shell went (a `cmd &` in a subshell is handed to systemd): the agent's name is in its env
            try: env = dict(x.split("=", 1) for x in Path(f"/proc/{pid}/environ").read_bytes().decode(errors="replace").split("\0") if "=" in x)
            except OSError: env = {}
            r = next((r for r in runs.values() if r.get("name") and r.get("name") == env.get("HIVE_NAME")), None)
            if r: agent, thread = r["name"], r.get("thread")
        parent, depth = (f"pid{anc[0]}-{procs[anc[0]][1]}", 2) if anc else (None, 1)   # with its start, since a pid is used again
        args = _args(argv)
        desc = _prompt(w, args)
        try: cwd = os.readlink(f"/proc/{pid}/cwd")
        except OSError: cwd = None
        cwd = tilde(cwd)
        typ = k
        by = None
        if not agent:
            pp = procs.get(ppid)
            if k == "claude -p" and "stream-json" in (_opt(args, "--input-format") or "") and pp and any("starter.py" in x for x in pp[2]) and not desc:
                typ, desc, by = "warm agent", "booted ahead for the next new agent; waits for its first post", "starter"
            else:
                unit = _unit(pid)
                by = prog if not unit or unit == prog or (prog or "").startswith("tmux") else f"{prog} ({unit})" if prog else unit
        if not desc: desc = "task on stdin" + (f", in {cwd}" if cwd and cwd != "~" else "")   # what it came from is in via and by
        t0 = boot + start / tick if boot else None
        out.append({"harness": "codex" if w == "codex" else "claude-code", "kind": "process", "id": f"pid{pid}-{start}", "pid": pid, "parent": parent,
                    "up": agentic[anc[0]][1] if anc else None,           # what the parent is: it can be gone from the list before this one
                    "type": typ, "desc": desc, "model": _opt(args, "--model", "-m"), "mode": "process", "depth": depth,
                    "start": iso(t0) if t0 else None, "end": iso(now), "state": "running", "calls": None, "tools": None, "out_tokens": None,
                    "usd": None, "file": None, "moved": now, "agent": agent, "agent_thread": thread, "by": by, "via": via, "cwd": cwd})
    return out


STORE = HOME / ".cache" / "hive-dash" / "processes.sqlite"   # not in the backup: a task's first line can say anything
KEEP = 7 * 86400
GAP, LONG = 600, 6 * 3600   # what one script starts is one row until it has been quiet for 10 min, or for at most 6 h


def _going(i):
    """Is the process with this row id still up? Not when its pid is another's by now, when it is a zombie, or when it runs something else."""
    pid, _, start = i[3:].partition("-")
    p = _proc(pid)
    return bool(p and str(p[1]) == start and _which(p[2]))


def _looks_like_one(pid):
    """Does this pid run claude or codex? Only the first two words of its command line are read, so a new pid costs next to nothing."""
    try:
        with open(f"/proc/{pid}/cmdline", "rb") as f: words = f.read(4096).split(b"\0")[:2]
    except OSError: return False
    return bool(_which([w.decode(errors="replace") for w in words if w]))


class Watch:
    """Notes every process processes() lists, from its start to its end, so that one that has ended can still be listed (kept()): a
    claude -p leaves no file that says who started it, and most leave none at all. The dash runs one (run()); a lock file makes a
    second dash stand by. Every second it reads the pids that are new, each twice, since a fresh fork still shows its parent's command
    line. processes() runs only after a find, and every half minute. One that starts and ends between two looks is missed."""
    def __init__(self, path=None, fakes=False):
        self.path, self.fakes = Path(path or STORE), fakes      # fakes: keep a test's python that calls itself claude too
        self.fd, self.con, self.looks, self.open, self.full, self.touched = None, None, {}, set(), 0, 0

    def db(self):
        """In WAL mode and kept open, so a commit waits for no disk and a reader for no commit: on a busy disk that took 20 s."""
        os.close(os.open(self.path, os.O_RDWR | os.O_CREAT, 0o600))
        con = sqlite3.connect(self.path, timeout=10)
        con.execute("PRAGMA journal_mode = WAL"); con.execute("PRAGMA synchronous = NORMAL")
        con.execute("CREATE TABLE IF NOT EXISTS process (id TEXT PRIMARY KEY, start REAL, end REAL, row TEXT)")
        return con

    def start(self):
        """Take the lock; False while another dash has it. A row left open whose process went meanwhile ended after the last look,
        and the lock file's time says when that was."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(f"{self.path}.lock", os.O_RDWR | os.O_CREAT, 0o600)
        try: fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError: os.close(fd); return False
        self.fd, last = fd, os.fstat(fd).st_mtime
        self.con = self.db()
        left = {i for i, in self.con.execute("SELECT id FROM process WHERE end IS NULL")}
        self.open = {i for i in left if _going(i)}
        with self.con: self.con.executemany("UPDATE process SET end = max(start, ?) WHERE id = ?", [(last, i) for i in left - self.open])
        return True

    def stop(self):
        if self.con: self.con.close(); self.con = None
        if self.fd is not None: os.close(self.fd); self.fd = None

    def wanted(self, r):
        """Not the starter's own (a warm agent, or an agent's run a moment before its file is in ~/run), nor a test's fake."""
        if r["type"] == "warm agent" or r["via"] == "starter.py": return False
        try: exe = os.path.basename(os.readlink(f"/proc/{r['pid']}/exe"))
        except OSError: return False
        return self.fakes or not (exe in SHELLS or exe.startswith("python"))

    def look(self, now=None, runs=None):
        now = now or time.time()
        pids = [int(d) for d in os.listdir("/proc") if d.isdigit()]
        found = [p for p in pids if self.looks.get(p, 0) < 2 and _looks_like_one(p)]
        self.looks = {p: min(self.looks.get(p, 0) + 1, 2) for p in pids}
        gone, new, taken = {i for i in self.open if not _going(i)}, {}, set()
        if found or now - self.full >= 30:
            up = {r["id"]: r for r in processes(runs, now)}
            self.full = now
            new = {i: r for i, r in up.items() if i not in self.open and self.wanted(r)}
            for i in self.open - gone - set(up): (taken if _going(i) else gone).add(i)   # up but not listed: it is an agent's run after all
        if gone or new or taken:
            with self.con as con:
                con.executemany("INSERT OR REPLACE INTO process VALUES (?, ?, NULL, ?)", [(i, stamp(r["start"]) or now, json.dumps(r)) for i, r in new.items()])
                con.executemany("UPDATE process SET end = max(start, ?) WHERE id = ?", [(now, i) for i in gone])
                con.executemany("DELETE FROM process WHERE id = ?", [(i,) for i in taken])
                con.execute("DELETE FROM process WHERE end < ?", (now - KEEP,))
            self.open = (self.open | set(new)) - gone - taken
        if now - self.touched >= 10: os.stat(self.path); os.utime(f"{self.path}.lock"); self.touched = now   # by name: fails if they were cleared away

    def run(self):
        """For good, in a thread. What goes wrong is said once a minute at most, and it starts afresh."""
        if not os.path.isdir("/proc"): return
        said = 0
        while True:
            try:
                if self.fd is None and not self.start(): time.sleep(2); continue
                self.look()
            except Exception as ex:
                if time.time() - said > 60: said = time.time(); print(f"(watching claude and codex processes: {type(ex).__name__}: {ex})", file=sys.stderr, flush=True)
                self.stop()
            time.sleep(1)


def stamp(t):
    try: return dt.datetime.fromisoformat(t).timestamp()
    except (TypeError, ValueError): return None


def fold(rows):
    """What a script started, as one row per owner, script, kind and model, since a grader makes hundreds of calls a day: runs says how
    many, ms how long they took together, and the task is the last one's. A tmux session is no script."""
    return folded(sorted(rows, key=lambda r: r["start"] or ""))


def folded(rows):
    """fold() for rows that come in the order they started. It holds only what it gives back, so they can be read as it goes."""
    out, last = [], {}
    for r in rows:
        a, b = stamp(r["start"]) or 0, stamp(r["end"]) or 0
        r = {**r, "runs": 1, "ms": int(max(0, b - a) * 1000)}
        if not r["via"] or r["via"].startswith("tmux"): out.append(r); continue
        k = (r["agent"], r["by"], r["via"], r["type"], r["model"]); g = last.get(k)
        if g is None or a - stamp(g["end"]) > GAP or a - stamp(g["start"]) > LONG: last[k] = r; out.append(r); continue
        going = "running" in (g["state"], r["state"])
        g.update({**r, "id": g["id"], "start": g["start"], "end": max(g["end"], r["end"]), "moved": max(g["moved"], r["moved"]), "runs": g["runs"] + 1,
                  "ms": g["ms"] + r["ms"], "state": "running" if going else r["state"]})
    return out


def kept(since, live=(), path=None):
    """The processes that ended since then, from what Watch noted, together with those up now (live), folded. An ended one says "ended",
    not "done": nobody was told how it went. Of one that is up, who started it comes from the note, taken while its parents were there."""
    path, up = Path(path or STORE), {r["id"]: r for r in live}
    if not path.exists(): return fold(up.values())
    try: last = os.stat(f"{path}.lock").st_mtime
    except OSError: last = 0
    con = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=5)
    want = "(end IS NULL OR end >= ?)"

    def noted():
        """A few at a time, in the order they started: a week of graders is 136,000 rows, and all of them at once took the dash 570 MB (2026-12-31)."""
        order = [i for i, in con.execute(f"SELECT rowid FROM process WHERE {want} ORDER BY start, rowid", (since,))]
        for n in range(0, len(order), 500):
            part = order[n:n + 500]
            got = {i: x for i, *x in con.execute(f"SELECT rowid, id, start, end, row FROM process WHERE rowid IN ({','.join('?' * len(part))})", part)}
            for i, t0, t1, row in (got[k] for k in part if k in got):
                if i in up: continue
                if t1 is None:
                    if _going(i): continue                       # an agent's run by now
                    t1 = max(t0, last)                           # it went after the last look
                if t1 >= since: yield {**json.loads(row), "end": iso(t1), "state": "ended", "moved": t1}

    try:
        con.execute("BEGIN")                                     # one moment for all the reads below
        for i, r in list(up.items()):
            for row, in con.execute(f"SELECT row FROM process WHERE id = ? AND {want}", (i, since)): up[i] = {**json.loads(row), **{k: r[k] for k in ("end", "state", "moved")}}
        start = lambda r: r["start"] or ""
        return folded(heapq.merge(sorted(up.values(), key=start), noted(), key=start))
    finally: con.close()


def kept_apart(since, live=(), path=None):
    """kept(), read in a program of its own. A week of graders is 136,000 notes, a second and a half of work every 45 s while a page
    lists the helpers, and inside the dash every other answer waited behind it (2026-12-31). Read here after all if that fails."""
    try:
        r = subprocess.run([sys.executable, "-I", os.path.abspath(__file__), "--kept", repr(float(since)), str(path or STORE)],
                           input=json.dumps(list(live)), capture_output=True, text=True, timeout=120)
        if r.returncode: raise ValueError((r.stderr.strip().splitlines() or [f"exit {r.returncode}"])[-1][:200])
        return json.loads(r.stdout)
    except (OSError, ValueError, subprocess.SubprocessError) as ex:
        print(f"(ended processes read in the dash itself: {type(ex).__name__}: {ex})", file=sys.stderr, flush=True)
        return kept(since, live, path)


WF_DONE = {"completed", "failed", "error", "killed", "stopped", "cancelled", "canceled"}


def workflows(since, cm=None, st=None, up=None, dirs=None):
    """Workflow runs (Claude Code's Workflow tool) an Hive run started: <login>/projects/<dir>/<session>/workflows/wf_*.json.
    Their agents are helpers already; this row is the script that drove them."""
    if dirs is None: dirs = chats(cm.logins() if cm else [str(HOME / ".claude")])
    st = st if st is not None else starts(); up = up if up is not None else alive()
    for f in files_in(dirs, "workflows", "wf_", ".json"):
        try: mt = os.path.getmtime(f)
        except OSError: continue
        if mt < since: continue
        try: d = json.loads(Path(f).read_text())
        except (OSError, ValueError): continue
        sess = Path(f).parent.parent.name; e = st.get(sess) or {}
        t0 = (d.get("startTime") or 0) / 1000 or mt
        status = str(d.get("status") or "").lower()
        state = "done" if status in WF_DONE else "running" if sess in up else "stopped"
        yield {"harness": "claude-code", "kind": "workflow", "session": sess, "id": d.get("runId") or Path(f).stem, "parent": None,
               "type": "workflow", "desc": d.get("workflowName") or d.get("summary") or "", "model": d.get("defaultModel"), "mode": "workflow",
               "depth": 1, "start": iso(t0), "end": iso(t0 + (d.get("durationMs") or 0) / 1000) if state == "done" else iso(mt), "state": state,
               "calls": d.get("agentCount"), "tools": d.get("totalToolCalls"), "out_tokens": d.get("totalTokens"), "usd": None, "file": f,
               "moved": mt, "agent": e.get("name"), "agent_thread": e.get("thread")}


def cloud(since):
    """Claude Code sessions in the cloud, from the rows `hive cloud` keeps (cloud.py). Those don't know how a session is doing: one
    says running until somebody marks it, and `checked` is when somebody last looked at it."""
    spec = importlib.util.spec_from_file_location("h2cloud", Path(__file__).with_name("cloud.py"))
    c = importlib.util.module_from_spec(spec); spec.loader.exec_module(c)
    for r in c.rows():
        t0, seen = c.stamp(r.get("started")), c.stamp(r.get("checked"))
        t1 = time.time() if r["state"] == "running" else c.stamp(r.get("ended")) or t0
        if t1 < since: continue
        yield {"harness": "claude-code", "kind": "cloud", "id": r["id"], "parent": None, "type": "cloud", "desc": r.get("title") or "",
               "model": r.get("model"), "mode": "cloud", "depth": 1, "start": iso(t0) if t0 else None, "end": iso(t1) if t1 else None, "state": r["state"],
               "calls": None, "tools": None, "out_tokens": None, "usd": None, "file": None, "moved": t1, "agent": r.get("agent"),
               "agent_thread": r.get("thread"), "by": "hive cloud" if r.get("repo") and not r.get("agent") else None, "cwd": tilde(r.get("repo")), "url": r.get("url"), "login": r.get("login"),
               "checked": iso(seen) if seen else None}


def dur(a, b):
    try: s = int((dt.datetime.fromisoformat(b.replace("Z", "+00:00")) - dt.datetime.fromisoformat(a.replace("Z", "+00:00"))).total_seconds())
    except (AttributeError, ValueError, TypeError): return "?"
    return span(s)


def span(s):
    return f"{s}s" if s < 60 else f"{s // 60}m{s % 60:02d}s" if s < 3600 else f"{s // 3600}h{s % 3600 // 60:02d}m"


def collect(since, memo=None):
    cm = _cost()
    st = starts(); up = alive(); dirs = chats(cm.logins() if cm else [str(HOME / ".claude")])
    by_codex = {}
    for s, e in st.items():
        if e.get("harness") == "codex" and e.get("out"):
            t = codex_thread(e["out"])
            if t: by_codex[t] = e
    out, seen = [], {}
    for h in claude_helpers(since, cm, memo, dirs):
        # a run that moves to another login takes its session folder along, so one helper can sit under several logins: keep the
        # copy that went furthest (most calls, then latest, then the one whose .meta.json was written last), once
        k = (h["session"], h["id"]); o = seen.get(k); far = lambda x: (x["calls"], x["end"] or "", x["meta_at"])
        if o is not None and far(o) >= far(h): continue
        e = st.get(h["session"]) or {}
        seen[k] = settle({**h, "agent": e.get("name"), "agent_thread": e.get("thread")}, h["session"] in up)
    out.extend(seen.values())
    for h in codex_helpers(since):
        e = by_codex.get(h["thread"]) or {}
        out.append(settle({**h, "agent": e.get("name"), "agent_thread": e.get("thread")}, bool(e.get("out")) and e["out"] in up))
    out.extend(workflows(since, cm, st, up, dirs))
    try: out.extend(cloud(since))
    except Exception as ex: print(f"(cloud sessions unreadable: {type(ex).__name__}: {ex})", file=sys.stderr)
    live = []
    try: live = processes()
    except OSError as ex: print(f"(processes unreadable: {ex})", file=sys.stderr)
    try: out.extend((kept if memo is None else kept_apart)(since, live))   # memo: a dash asks, again and again
    except (OSError, ValueError, sqlite3.Error) as ex: out.extend(live); print(f"(ended processes unreadable: {type(ex).__name__}: {ex})", file=sys.stderr)
    return out


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if argv[:1] == ["--kept"]:   # kept_apart()'s own call
        json.dump(kept(float(argv[1]), json.load(sys.stdin), argv[2]), sys.stdout); return
    ap = argparse.ArgumentParser(prog="hive subagents", description="Helpers the Hive's agents started inside Claude Code (Agent tool) or Codex (multi_agent), and every claude or codex process outside the agents' own runs (claude -p, codex exec, workflow scripts, a tmux session; ended ones for 7 days, as noted by the dash) and the cloud sessions of hive cloud, grouped by who started each.")
    ap.add_argument("names", nargs="*", help="only these agents (e.g. a1b2c)")
    ap.add_argument("--since", default="24h", help="how far back by last activity: 2h, 3d, 1w or an ISO time (default 24h)")
    ap.add_argument("--running", action="store_true", help="only helpers still running")
    ap.add_argument("--all", action="store_true", help="also helpers of sessions Hive didn't start (your own CLI sessions)")
    ap.add_argument("--json", action="store_true", help="one JSON object per helper")
    ap.add_argument("-v", "--files", action="store_true", help="also each helper's transcript path, or a cloud session's address")
    a = ap.parse_args(argv)
    cm = _cost()
    cut = cm.parse_since(a.since).timestamp() if cm else time.time() - 86400
    rows = collect(cut)
    want = {n.lstrip("@").lower() for n in a.names}
    rows = [r for r in rows if (a.all or r["agent"] or r.get("by")) and (not want or (r["agent"] or "").lower() in want) and (not a.running or r["state"] == "running")]
    rows.sort(key=lambda r: (r["start"] or ""))
    if a.json:
        for r in rows: print(json.dumps(r))
        return
    if not rows:
        print(f"No subagents{' running' if a.running else ''} since {a.since}{' for ' + ', '.join(sorted(want)) if want else ''}."); return
    groups = {}
    for r in rows: groups.setdefault((r["agent"] and "@" + r["agent"] or r.get("by") and "started by " + r["by"] or "(not an Hive run)", r["agent_thread"], r["harness"], r.get("session") or r.get("thread")), []).append(r)
    tot = sum(r["usd"] or 0 for r in rows)
    print(f"{len(rows)} subagents in {len(groups)} runs since {a.since}" + (f", ${tot:.2f} at list prices" if tot else "") + ". Times UTC.")
    for (name, thread, harness, sess), hs in groups.items():
        print(f"\n{name}" + (f"  thread {thread}" if thread else "") + f"  {harness}" + (f"  session {sess}" if name.startswith("(") else ""))
        for r in hs:
            bits = [(r["start"] or "?")[5:16].replace("T", " "), f"{span(r['ms'] // 1000) if r.get('runs', 1) > 1 else dur(r['start'], r['end']):>7}", f"{r['state']:<8}",
                    (("subagent " if r.get("kind") == "subagent" else "") + (r["type"] or "?"))[:28] + (f" from {r['via']}" if r.get("via") else ""), (r["model"] or "?").replace("claude-", ""), {"background": "bg", "foreground": "fg", "process": "proc"}.get(r["mode"], "")]
            if r.get("runs", 1) > 1: bits.append(f"{r['runs']} runs")
            if r["calls"] is not None: bits.append(f"{r['calls']} calls")
            if r["usd"] is not None: bits.append(f"${r['usd']:.2f}")
            elif r["out_tokens"]: bits.append(f"{r['out_tokens']} tok")
            if r.get("kind") == "cloud" and r["state"] == "running": bits.append(f"checked {r['checked'][5:16].replace('T', ' ')}" if r["checked"] else "never checked")
            d = " ".join(str(r["desc"]).split())
            print("  " + "  ".join(b for b in bits if b) + f"  {d[:70]!r}")
            if a.files: print(f"      {r['file'] or r.get('url') or ('pid %s in %s' % (r.get('pid'), r.get('cwd')) if r.get('pid') else '')}")


if __name__ == "__main__":
    main()
