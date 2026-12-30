#!/usr/bin/env python3
"""hive-cost: what the Hive's model use would have cost at API list prices, per project and board.

Read-only. Reads the transcripts Claude Code already writes
(<login>/projects/*/<session>.jsonl and their subagents/) plus ~/log.jsonl
(which agent/thread each session run was, and what it booked at its end). Nothing is added to agents.
What a run booked beyond the calls in its files is a line of its own, model "(not split by model)".

Attribution of one model call (one assistant message):
  project/board  from the call's cwd: ~/projects/<p>[-<agent>...]/boards/<b>/...
                 (worktrees like proj-a73b6 fold into proj), ~/modules/<m> -> module:<m>.
                 If cwd is ~ (agent working by absolute paths), the session's last
                 known project/board is carried forward; before any, it's "(home)".
                 If cwd gives a project but no board, the board is taken from the git
                 branch when it names one of the project's boards (hive/bms-4s-route).
  agent/thread   the starter run (log.jsonl 'start') the call falls in.
Prices are a table below (per MTok), checked against the CLI's own costUSD.

What each transcript holds is kept in ~/.cache/hive-cost/calls.db, so a run reads only what was written since
the last one. Safe to delete: the next run reads everything again.
"""
import argparse, bisect, collections, datetime as dt, fcntl, functools, glob, hashlib, importlib.util, json, os, re, sqlite3, stat, sys, time, zlib

HOME = os.path.expanduser("~")
PROJ = os.path.join(HOME, "projects")

# $/MTok: input, output, cache read. Cache writes: 5m = 1.25x input, 1h = 2x input.
PRICES = {
    "claude-fable-5-2": (8, 40, 0.20), "claude-mythos-5-2": (8, 40, 0.20),
    "claude-fable-5-1": (10, 50, 0.25), "claude-mythos-5-1": (10, 50, 0.25),
    "claude-fable-5": (10, 50, 1.0),
    "claude-opus-5-6": (4, 20, 0.20), "claude-opus-5-5": (4, 20, 0.20), "claude-opus-5": (5, 25, 0.50),
    "claude-opus-4-8": (5, 25, 0.50), "claude-opus-4-7": (5, 25, 0.50), "claude-opus-4-6": (5, 25, 0.50),
    "claude-sonnet-5-6": (2, 10, 0.10), "claude-sonnet-5-5": (2, 10, 0.10), "claude-sonnet-5": (2, 10, 0.20), "claude-sonnet-4-6": (3, 15, 0.30),
    "claude-haiku-5-5": (0.10, 0.50, 0.01), "claude-haiku-4-5": (1, 5, 0.10),
}
WEB_SEARCH = 10 / 1000  # $ per request
NOT_H2, NO_CHAT = "(not started by hive)", "(no chat)"   # rows of `--by ask` that aren't a chat
UNSEEN = "(not split by model)"   # the model of money a run booked that is in no file: the app shows these words beside the models' names
unknown_models = collections.Counter()


def price(model, u):
    if model == "<synthetic>" or not model:
        return 0.0
    base = re.sub(r"-\d{8}$", "", model)
    p = PRICES.get(base)
    if p is None:
        unknown_models[model] += 1
        p = PRICES["claude-opus-5-5"]
    pin, pout, pread = p
    cc = u.get("cache_creation") or {}
    w1 = cc.get("ephemeral_1h_input_tokens", 0) or 0
    w5 = cc.get("ephemeral_5m_input_tokens", 0) or 0
    if not cc:
        w5 = u.get("cache_creation_input_tokens", 0) or 0
    inp, out, rd = u.get("input_tokens", 0) or 0, u.get("output_tokens", 0) or 0, u.get("cache_read_input_tokens", 0) or 0
    if base == "claude-haiku-5-5" and inp + w1 + w5 + rd > 100_000:
        pin, pout, pread = 0.50, 2.50, 0.05
    mult = 2.0 if u.get("speed") == "fast" else 1.0
    usd = (inp * pin + out * pout + w5 * pin * 1.25 + w1 * pin * 2 + rd * pread) / 1e6 * mult
    stu = u.get("server_tool_use") or {}
    return usd + (stu.get("web_search_requests", 0) or 0) * WEB_SEARCH


def tokens_of(u):
    """[input, output, cache read, cache write] of one call."""
    cc = u.get("cache_creation") or {}
    write = (cc.get("ephemeral_1h_input_tokens", 0) or 0) + (cc.get("ephemeral_5m_input_tokens", 0) or 0) if cc else u.get("cache_creation_input_tokens", 0) or 0
    return [u.get("input_tokens", 0) or 0, u.get("output_tokens", 0) or 0, u.get("cache_read_input_tokens", 0) or 0, write]


_boards = {}
def boards_of(project):
    if project not in _boards:
        d = os.path.join(PROJ, project, "boards")
        _boards[project] = sorted(os.listdir(d), key=len, reverse=True) if os.path.isdir(d) else []
    return _boards[project]


def _first_line(p):
    """The first line of a small plain file, or "" (a folder, a pipe, a link or no such file)."""
    try: fd = os.open(p, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    except (OSError, ValueError): return ""
    try: return os.read(fd, 4096).decode("utf-8", "replace").split("\n", 1)[0].strip() if stat.S_ISREG(os.fstat(fd).st_mode) else ""
    except OSError: return ""
    finally: os.close(fd)


_bases = {}
def base_project(name):
    """Fold worktrees and per-agent clones into their project:
    a git worktree -> the repo it belongs to;
    a clone named <base>-a<4 hex>... -> <base>."""
    if name in _bases:
        return _bases[name]
    out = name
    # The worktree's own .git file and the "commondir" it leads to say which repo it belongs to. Read, not asked of git: agents write
    # these folders, and git runs commands a repo's config names. git also took a process per project.
    dot = os.path.join(PROJ, name, ".git"); gd = f"gitdir: {dot}" if os.path.isdir(dot) else _first_line(dot)   # a folder: its own repo, or a link to another's
    if gd.startswith("gitdir:"):
        gd = os.path.join(PROJ, name, gd[7:].strip())
        try: cd = os.path.realpath(os.path.join(gd, _first_line(os.path.join(gd, "commondir")) or "."))
        except ValueError: cd = ""   # a zero byte in the name
        if cd.endswith("/.git") and os.path.dirname(os.path.dirname(cd)) == os.path.realpath(PROJ):
            out = os.path.basename(os.path.dirname(cd))
    m = re.match(r"^(.*?)-a[0-9a-f]{4}(?:[-a-z0-9]*)?$", out)
    if m and os.path.isdir(os.path.join(PROJ, m.group(1))):
        out = m.group(1)
    _bases[name] = out
    return out


def _norm(x):
    return re.sub(r"[^a-z0-9]", "", x.lower())


def board_from_thread(project, thread):
    """hwlab-bms4s -> bms-4s when that's one of the project's boards."""
    t = _norm(thread.split("-", 1)[1] if "-" in thread else thread)
    for b in boards_of(project):
        if _norm(b) == t:
            return b
    return None


def place(cwd, branch):
    """-> (project, board) or None when cwd says nothing (home, /tmp...)."""
    if not cwd:
        return None
    if cwd.startswith(PROJ + "/"):
        parts = cwd[len(PROJ) + 1:].split("/")
        proj = base_project(parts[0])
        board = parts[2] if len(parts) > 2 and parts[1] == "boards" else None
        if board is None and branch:
            for b in boards_of(proj):
                if b in branch:
                    board = b
                    break
        return proj, board
    mod = os.path.join(HOME, "modules") + "/"
    if cwd.startswith(mod):
        return "module:" + cwd[len(mod):].split("/")[0], None
    return None


def load_runs():
    """session -> sorted [(start_ts, name, thread)] from ~/log.jsonl."""
    runs = collections.defaultdict(list)
    try:
        for line in open(os.path.join(HOME, "log.jsonl")):
            try:
                e = json.loads(line)
            except ValueError:
                continue
            if e.get("event") == "start" and e.get("session"):
                runs[e["session"]].append((e["at"][:19], e.get("name", "?"), e.get("thread") or "-"))
    except FileNotFoundError:
        pass
    for v in runs.values():
        v.sort()
    return runs


def asks():
    """For `--by ask`: (thread -> the chat its work came from, thread -> its title). The chat is the nearest thread up that a person wrote in: the
    thread itself, else the one its first post names as `parent`, else the one its first writer was running in at that moment. None: no such chat."""
    def lines(*path):
        try:
            with open(os.path.join(HOME, *path), encoding="utf-8", errors="replace") as f:
                for line in f:
                    try: yield json.loads(line)
                    except ValueError: continue
        except FileNotFoundError: return
    first, asked, ran = {}, set(), collections.defaultdict(list)
    for p in lines("board.jsonl"):
        th = p.get("thread") or p.get("id")
        first.setdefault(th, p)
        if str(p.get("from")).lower() == "person": asked.add(th)
    for rs in load_runs().values():
        for at, name, th in rs: ran[name].append((at, th))
    for rs in ran.values(): rs.sort()
    names = {r.get("thread"): r.get("title") for r in lines(".hive", "renamed.jsonl")}

    def up(th):
        p = first.get(th, {}); rs = ran.get(p.get("from"), [])
        i = bisect.bisect(rs, (str(p.get("at"))[:19], "\uffff"))
        return p.get("parent") or (rs[i - 1][1] if i else None)

    @functools.cache
    def chat(th):
        seen = set()
        while th and th not in seen:
            if th in asked: return th
            seen.add(th); th = up(th)

    def title(th):
        """What it was renamed to, else its name, else the first line of its first post without who sent it from where."""
        if names.get(th) or not re.fullmatch(r"[0-9a-f]{12}", th): return names.get(th) or th
        return re.sub(r"^(@[\w-]+[\s,:]*)*(\(from [^)]*\)\s*)?", "", str(first[th].get("text")).strip()).split("\n")[0] or th
    return chat, title


def load_booked():
    """session -> [(start, end, usd)] of its ended runs: what each added to the chat's bill, as core/day_spend.py works it out from ~/log.jsonl."""
    booked, core = collections.defaultdict(list), os.path.join(HOME, "core", "day_spend.py")
    if not os.path.exists(core): return booked
    try:
        spec = importlib.util.spec_from_file_location("h2_day_spend", core); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
        for r in m.runs_of(os.path.join(HOME, "log.jsonl"), "9"):   # "9": every date sorts before it
            if r["session"] and r["end"] and r["usd"] is not None: booked[r["session"]].append((r["start"][:19], r["end"][:19], r["usd"]))
    except Exception as e:
        print(f"hive-cost: can't read what the runs booked ({type(e).__name__}: {e}); money in no file is left out", file=sys.stderr); booked.clear()
    for v in booked.values(): v.sort(key=lambda r: r[1])
    return booked


def logins():
    try:
        cfg = json.load(open(os.path.join(HOME, "core", "config.json")))
        return [os.path.expanduser(l) for l in cfg.get("logins", ["~/.claude"])]
    except Exception:
        return [os.path.join(HOME, ".claude")]


CACHE = os.path.join(HOME, ".cache", "hive-cost", "calls.db")
FORMAT = 1       # raise it when a kept call changes shape: the cache is then built again
TAIL = 2000      # the bytes before the kept place must be the same ones, or the file is read from the start
RECORD = ".jsonl.record"
SAVE_S = 5       # a run that is stopped halfway loses at most this much reading


def _slim(u):
    """The parts of a call's usage that price() and tokens_of() read."""
    out = {k: u[k] for k in ("input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens", "speed") if u.get(k)}
    cc = u.get("cache_creation")
    if cc: out["cache_creation"] = {k: cc.get(k, 0) or 0 for k in ("ephemeral_5m_input_tokens", "ephemeral_1h_input_tokens")}
    web = (u.get("server_tool_use") or {}).get("web_search_requests")
    if web: out["server_tool_use"] = {"web_search_requests": web}
    return out


def _call(raw, chat=None):
    """(message id, [time, model, usage, cwd, branch]) of one transcript line, None when it isn't a model call. chat: the one this helper's file lies under."""
    if b'"assistant"' not in raw or b'"usage"' not in raw: return None
    try: d = json.loads(raw.decode("utf-8", "replace"))
    except ValueError: return None
    if not isinstance(d, dict) or d.get("type") != "assistant": return None
    if d.get("requestSessionId") and d["requestSessionId"] != d.get("sessionId"): return None   # a copy from the chat this one came out of: it counts there
    if chat and d.get("sessionId") not in (None, "", chat): return None   # the chat has moved to a new file and the helper's file lies under both: it counts under the other
    m = d.get("message") or {}
    if not m.get("usage"): return None
    return m.get("id") or d.get("uuid"), [d.get("timestamp") or "", m.get("model"), _slim(m["usage"]), d.get("cwd"), d.get("gitBranch")]


def _shortenings(fh):
    """The calls of a chat's record file, as in _call(). The calls that shorten a long chat are in no transcript: here an answer ("came") has the
    usage, and the question it hangs under ("sent", a line or two up) the model."""
    sent, up, out = {}, {}, {}
    for raw in fh:
        try: d = json.loads(raw.decode("utf-8", "replace"))
        except ValueError: continue   # half a line: the file has grown by the next run, and is read whole again
        if not isinstance(d, dict): continue
        at, x = d.get("uuid"), d.get("parentUuid"); up[at] = x; a = d.get("attachment")
        if not isinstance(a, dict) or a.get("type") != "model_call": continue
        if isinstance(a.get("sent"), dict): sent[at] = a["sent"].get("model")
        came = a.get("came")
        if not isinstance(came, dict) or not came.get("usage"): continue
        for _ in range(60):
            if x is None or x in sent: break
            x = up.get(x)
        out[at] = [d.get("timestamp") or "", sent.get(x), _slim(came["usage"]), d.get("cwd"), d.get("gitBranch")]
    return out


def _pack(msgs): return zlib.compress(json.dumps(msgs, separators=(",", ":")).encode(), 3)
def _unpack(b): return json.loads(zlib.decompress(b))


def _open_cache():
    """The kept calls, one row per transcript. Without a cache folder it works in memory, and keeps nothing."""
    make = ("CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, ino INT, size INT, mtime INT, off INT, mark BLOB, msgs BLOB) WITHOUT ROWID")
    def ready(path):
        db = sqlite3.connect(path, timeout=60)
        if db.execute("PRAGMA user_version").fetchone()[0] != FORMAT:
            db.execute("DROP TABLE IF EXISTS files"); db.execute(f"PRAGMA user_version={FORMAT}")
        db.execute(make); db.execute("SELECT path FROM files LIMIT 1").fetchone(); db.commit()
        return db
    try:
        os.makedirs(os.path.dirname(CACHE), exist_ok=True)
        try: return ready(CACHE)
        except sqlite3.OperationalError: raise   # locked or no room: leave the file alone
        except sqlite3.DatabaseError:            # not a database any more
            os.unlink(CACHE); return ready(CACHE)
    except (OSError, sqlite3.Error) as e:
        print(f"hive-cost: no cache ({e}); reading every transcript", file=sys.stderr)
        return ready(":memory:")


def _mark(fh, off):
    """A fingerprint of the last bytes before `off`."""
    fh.seek(max(0, off - TAIL)); return hashlib.blake2b(fh.read(min(off, TAIL)), digest_size=16).digest()


def _read_new(f, st, row):
    """The row for one transcript, reading only past the place kept in `row` (transcripts only grow; one that was replaced or cut is read again)."""
    off, msgs = 0, {}; chat = os.path.basename(f.split("/subagents/")[0]) if "/subagents/" in f else None   # a helper's file: core/chat_split.py, helpers()
    with open(f, "rb") as fh:
        if f.endswith(RECORD): return (st.st_ino, st.st_size, st.st_mtime_ns, 0, b"", _pack(_shortenings(fh)))   # at most 4 MB: whole, an answer needs the lines above it
        if row and row[0] == st.st_ino and row[3] <= st.st_size and _mark(fh, row[3]) == row[4]: off, msgs = row[3], _unpack(row[5])
        fh.seek(off)
        for raw in fh:
            c = _call(raw, chat)
            if c: msgs[c[0]] = c[1]
            if not raw.endswith(b"\n"): break   # a last line still being written: counted if whole, and read again next time
            off += len(raw)
        return (st.st_ino, st.st_size, st.st_mtime_ns, off, _mark(fh, off), _pack(msgs))


def _sync(db, files, every):
    """Bring the kept rows of `files` {path: stat} up to date; `every`: all transcripts there are, so rows of others go."""
    lock = None
    if db.execute("PRAGMA database_list").fetchone()[2]:
        lock = open(CACHE + ".lock", "w")   # one reader at a time: a second run waits and then finds the work done
        try: fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            print("hive-cost: another run is reading the transcripts, waiting for it", file=sys.stderr); fcntl.flock(lock, fcntl.LOCK_EX)
    try:
        have = {r[0]: r[1:] for r in db.execute("SELECT path, ino, size, mtime FROM files")}
        gone = [(p,) for p in have if p not in every]
        if gone: db.executemany("DELETE FROM files WHERE path=?", gone)
        saved = time.monotonic()
        for f, st in files.items():
            if have.get(f) == (st.st_ino, st.st_size, st.st_mtime_ns): continue
            try: new = _read_new(f, st, db.execute("SELECT ino, size, mtime, off, mark, msgs FROM files WHERE path=?", (f,)).fetchone())
            except OSError: continue
            db.execute("INSERT OR REPLACE INTO files VALUES (?,?,?,?,?,?,?)", (f, *new))
            if time.monotonic() - saved > SAVE_S: db.commit(); saved = time.monotonic()
        db.commit()
    finally:
        if lock: lock.close()


def _mains():
    """(every chat's transcript, the ones with a folder beside them). One listing per project says which chats have helpers' files, so the
    others (nearly all of some 80,000) aren't looked at three times each."""
    mains, folders = [], set()
    for d in (d for login in logins() for d in glob.glob(os.path.join(login, "projects", "*"))):
        try: names = os.listdir(d)
        except OSError: continue
        have = set(names)
        for n in names:
            if not n.endswith(".jsonl") or n.startswith("."): continue
            mains.append(os.path.join(d, n))
            if n[:-6] in have: folders.add(mains[-1])
    return mains, folders


def _subfiles(main):
    d = os.path.join(main[:-6], "subagents")
    try: return sorted(os.path.join(d, n) for n in os.listdir(d) if n.endswith(".jsonl") and not n.startswith("."))
    except OSError: return []


def _morefiles(main):
    """What calls() leaves out: the helpers a workflow started, and the record of the calls that shorten the chat."""
    d = os.path.join(main[:-6], "subagents"); rec = os.path.join(d, "model-calls", "calls" + RECORD)
    return sorted(glob.glob(os.path.join(glob.escape(d), "workflows", "wf_*", "agent-*.jsonl"))) + [rec] * os.path.isfile(rec)


def _unseen(booked, seen):
    """(start, end, usd, place) for each run that booked more than its calls in `seen` [(time, usd, place)] add up to; both in order of time."""
    i, pl, over = 0, None, 0.0
    for start, end, usd in booked:
        own = before = 0.0
        while i < len(seen) and seen[i][0] <= end:
            if seen[i][0] < start: before += seen[i][1]
            else: own += seen[i][1]
            pl = seen[i][2]; i += 1
        # `before`: calls of a run that was killed and booked nothing. The next booking holds them or it doesn't: whichever is nearer.
        left = usd - min((own, own + before), key=lambda x: abs(usd - x)) + over
        over = min(0.0, left)   # calls for more than was booked: the chat's next bookings have the rest
        if left >= 0.005: yield start, end, left, pl


def calls(since=None):
    """Yield dict per model call in the chats and their helpers' files, deduped by message id, in session order. `sub`: a helper's; `file`: where it was read."""
    return _walk(since, False)


def spend(since=None):
    """calls(), and the money that isn't there: the helpers a workflow started, the calls that shorten a long chat, and per ended run what it
    booked beyond all of those (model UNSEEN, no tokens, dated at the run's end). A run still going has booked nothing yet."""
    return _walk(since, True)


def _run_at(rs, ts):
    name, thread = NOT_H2, "-"
    for at, n, t in rs:
        if at <= ts[:19]:
            name, thread = n, t
        else:
            break
    return name, thread


def _walk(since, more):
    runs, booked = load_runs(), load_booked() if more else {}
    floor = since.strftime("%Y-%m-%dT%H:%M:%S") if since else ""  # transcripts are UTC
    mains, folders = _mains()
    copies = collections.Counter(os.path.basename(m) for m in mains)
    parts, every, want = {}, set(), {}   # transcript -> it and its subagents' files; all files; the ones this run needs, with their stat
    for main in mains:
        extra = _morefiles(main) if main in folders else []; every.update(extra)   # calls() names them too: a row not in `every` goes, and the next spend() would read its file again
        parts[main] = [main] + (_subfiles(main) if main in folders else []) + (extra if more else []); every.update(parts[main]); sts = {}
        for f in parts[main]:
            try: sts[f] = os.stat(f)
            except OSError: pass   # gone mid-scan (a session moved between logins or swept)
        if since and max((s.st_mtime for s in sts.values()), default=0) < since.timestamp(): del parts[main]
        else: want.update(sts)
    db = _open_cache()
    _sync(db, want, every)
    held, togo = {}, collections.Counter(os.path.basename(m)[:-6] for m in parts)   # a session on two logins: its bookings are met once, with the calls of both
    counted = collections.defaultdict(set)  # session -> message ids already yielded, only for a session stored on more than one login (moved between logins: same messages in each copy)
    for login in logins():
        for main in (m for m in mains if m.startswith(os.path.join(login, "projects") + os.sep)):
            session = os.path.basename(main)[:-6]
            if main not in parts:
                continue
            msgs = {}  # id -> record (last write wins; usage is final on every copy)
            for f in parts[main]:
                row = db.execute("SELECT msgs FROM files WHERE path=?", (f,)).fetchone()
                if row:
                    msgs.update((k, (*v, f)) for k, v in _unpack(row[0]).items())
            if copies[os.path.basename(main)] > 1:
                msgs = {k: v for k, v in msgs.items() if k not in counted[session]}
                counted[session].update(msgs)
            rs = runs.get(session, [])
            last, lastboard, seen = None, {}, held.pop(session, [])
            for ts, model, u, cwd, branch, f in sorted(msgs.values(), key=lambda r: r[0]):
                name, thread = _run_at(rs, ts)
                pl = place(cwd, branch) or last
                if pl and pl[1] is None and not pl[0].startswith("module:"):
                    b = board_from_thread(pl[0], thread) or lastboard.get(pl[0])
                    pl = (pl[0], b)
                if pl:
                    last = pl
                    if pl[1]:
                        lastboard[pl[0]] = pl[1]
                else:
                    pl = ("(home)", "thread " + thread)
                old = bool(ts) and ts[:19] < floor
                if old and not more:
                    continue
                usd = price(model, u)
                if more: seen.append((ts[:19], usd, pl))   # an old one too: its run may have booked it since
                if old:
                    continue
                yield {"ts": ts, "session": session, "model": model, "usd": usd,
                       "project": pl[0], "board": pl[1], "agent": name, "thread": thread, "sub": f != main and not f.endswith(RECORD),
                       "out": u.get("output_tokens", 0) or 0, "tokens": tokens_of(u), "file": f}
            togo[session] -= 1
            if togo[session]:
                held[session] = seen; continue
            for start, end, usd, pl in _unseen(booked.get(session, ()), sorted(seen, key=lambda s: s[0])):
                if end < floor:
                    continue
                name, thread = _run_at(rs, start); pl = pl or ("(home)", "thread " + thread)
                yield {"ts": end + "Z", "session": session, "model": UNSEEN, "usd": usd, "project": pl[0], "board": pl[1],
                       "agent": name, "thread": thread, "sub": False, "out": 0, "tokens": [0, 0, 0, 0], "file": None}


def local_day(ts):
    try:
        return dt.datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone().strftime("%Y-%m-%d")
    except ValueError:
        return ts[:10]


def parse_since(s):
    if not s:
        return None
    m = re.fullmatch(r"(\d+)([hdw])", s)
    if m:
        n, k = int(m.group(1)), m.group(2)
        return dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=n * {"h": 1, "d": 24, "w": 168}[k])
    d = dt.datetime.fromisoformat(s)  # local time, like the board, unless it carries an offset
    return (d if d.tzinfo else d.astimezone()).astimezone(dt.timezone.utc)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--since", help="24h, 7d, 2w or an ISO date/time (local, like the board)")
    ap.add_argument("--by", default="board", choices=["board", "project", "ask", "thread", "agent", "day", "model"],
                    help="ask: per chat a person wrote in, with the threads agents opened for it")
    ap.add_argument("--project", help="only this project")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    since = parse_since(a.since)
    tot = collections.defaultdict(lambda: [0.0, 0, 0])  # usd, calls, sessions(set later)
    sess = collections.defaultdict(set)
    toks = collections.defaultdict(lambda: [0, 0, 0, 0])
    models = collections.defaultdict(collections.Counter)  # key -> model -> usd
    sub_usd = collections.Counter()
    grand = unseen = 0.0
    chat, title = asks() if a.by == "ask" else (None, None)
    inside = collections.defaultdict(collections.Counter)   # --by ask: the chat -> each of its threads -> usd
    for c in spend(since):
        if a.project and c["project"] != a.project:
            continue
        key = {"board": (c["project"], c["board"] or "(project-wide)"), "project": (c["project"],),
               "thread": (c["thread"],), "agent": (c["agent"],), "day": (local_day(c["ts"]),),
               "model": (c["model"] or "?",), "ask": (chat and (NOT_H2 if c["agent"] == NOT_H2 else chat(c["thread"]) or NO_CHAT),)}[a.by]
        if chat: inside[key][c["thread"]] += c["usd"]
        t = tot[key]
        t[0] += c["usd"]; t[1] += c["model"] != UNSEEN
        sess[key].add(c["session"])
        grand += c["usd"]
        if c["model"] == UNSEEN: unseen += c["usd"]
        for i, n in enumerate(c["tokens"]):
            toks[key][i] += n
        models[key][c["model"] or "?"] += c["usd"]
        if c["sub"]:
            sub_usd[key] += c["usd"]
    rows = sorted(tot.items(), key=lambda kv: (-kv[1][0]) if a.by != "day" else kv[0])
    if a.by == "board":  # group boards under their project, projects by total
        ptot = collections.Counter()
        for k, v in tot.items():
            ptot[k[0]] += v[0]
        rows = sorted(tot.items(), key=lambda kv: (-ptot[kv[0][0]], kv[0][0], -kv[1][0]))
    if a.json:
        print(json.dumps({"since": a.since, "by": a.by, "total_usd": round(grand, 2), "unrecorded_usd": round(unseen, 2),
                          "rows": [{"key": list(k), "usd": round(v[0], 4), "calls": v[1], "sessions": len(sess[k]),
                                   "tokens": toks[k], "models": {m: round(u, 4) for m, u in models[k].items()}, "sub_usd": round(sub_usd[k], 4),
                                   **({"title": title(k[0]), "threads": {th: round(u, 4) for th, u in inside[k].most_common()}} if chat else {})} for k, v in rows],
                          "unknown_models": dict(unknown_models)}, indent=1))
        return
    print(f"API-list-price cost of Hive model use{' since ' + a.since if a.since else ''} (by {a.by}); Hive is on a plan, nobody is billed this.")
    lastp = None
    for k, v in rows:
        if a.by == "board":
            if k[0] != lastp:
                lastp = k[0]
                print(f"\n{k[0]:<38} ${ptot[k[0]]:>9.2f}")
            print(f"  {k[1]:<36} ${v[0]:>9.2f}  {v[1]:>6} calls  {len(sess[k]):>3} sessions")
        elif chat:
            n = 0 if k[0] == NOT_H2 else len(inside[k])
            print(f"{title(k[0])[:38]:<40} ${v[0]:>9.2f}  {100 * v[0] / (grand or 1):>5.1f}%  {f'{n} thread' + 's' * (n > 1) if n else '':>11}  {'' if k[0] in (NOT_H2, NO_CHAT) else k[0]}".rstrip())
        else:
            print(f"{' / '.join(k):<40} ${v[0]:>9.2f}  {v[1]:>6} calls  {len(sess[k]):>3} sessions")
    print(f"\n{'total':<40} ${grand:>9.2f}")
    if unseen >= 0.005: print(f"{'  of that, in no transcript':<40} ${unseen:>9.2f}  what runs booked at their end beyond their calls")
    if unknown_models:
        print("unpriced models (charged at opus-5-5 rates):", dict(unknown_models), file=sys.stderr)


if __name__ == "__main__":
    main()
