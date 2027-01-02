#!/usr/bin/env python3
"""How the knowledge base gets used: what agents were shown, what they went on to read, and searches worded again.

The `kb` commands write what they showed; inbox.py hands every Claude tool call to observe(). A read counts as following
a search only if its path (and line range, when it has one) is a result that search showed the same agent in the last
10 minutes: time alone proves nothing. Rules follow projects/kb-search/logruler.py: `needle` is its rule for what a later
tool call must hold, and a `touch` record is its "read within 8 tool calls", so its 261 of 434 stays comparable.

Only Claude Read and Bash calls are seen. Codex runs and other routes aren't, so nothing here can say a note went unread,
only that no read was observed. Stdlib only and cheap: the hook runs after every tool call, and never touches the index."""
import bisect, calendar, json, os, re, shlex, time
H = os.path.expanduser(os.environ.get("KB_HOME", "~"))
CACHE = os.path.join(os.path.expanduser("~/.cache/hive-kb") if "KB_HOME" not in os.environ else H + "/.cache/hive-kb")
QLOG, LIVE, CANDIDATES = CACHE + "/queries.jsonl", CACHE + "/live", H + "/kb/history/miss-candidates.jsonl"
DRAFT_S = 14 * 86400   # a draft's time to be read (kb-dream.md)
WINDOW, READS, CHAIN, SLACK = 600, 8, 180, 12   # seconds a read can follow a search; tool calls (logruler's READS); seconds between two wordings; lines a passage may have moved (gold_match)
SCOPE = ("kb/", "core/", "projects/", "modules/")
READERS = re.compile(r"\b(cat|head|tail|sed)\b|\bh2\s+read\b|\bcd\b")
WRITES = re.compile(r"(?<![0-9&])>")
OTHER_WAY, OTHER_CALLS = re.compile(r"(?:^|[|;&(\s])(?:rg|grep|egrep|fgrep|ag|gh)\s|\bh2\s+search\b"), 3   # a lookup another way: grep, gh, board search
PIPE_FILTER = re.compile(r"\s*(?:rg|grep|egrep|fgrep|ag)\b")

def own_step(path):
    """a read that is the agent's own next step, not a look elsewhere for what the find missed: its scratch ($TMPDIR, /tmp,
    ~/.cache), a file attached to a post (~/files/), or its own thread. K103 (hive-meta, 2026-11-26): these made about 1 in 10
    other-way records. Live from 2026-11-27T03:52Z (core K104); records before it include them."""
    if path.startswith("thread:"): t = woke_thread(); return bool(t) and path[7:] == t
    tmp = os.environ.get("TMPDIR") or "/nonexistent-tmpdir"
    if "$TMPDIR" in path or "${TMPDIR}" in path: return True
    if path.startswith(H + "/"): return any(path.startswith(H + r) for r in ("/.cache/", "/files/"))   # a home under TMPDIR (the tests') is still judged by where in it
    return any(path.startswith(r.rstrip("/") + "/") for r in (tmp, "/tmp"))

HEREDOC = re.compile(r"<<-?\s*(['\"]?)([A-Za-z_][\w-]*)\1")
SHELLS = re.compile(r"(?:^|[|;&(\s])(?:ba|z|da)?sh(?:\s+-\w+)*\s*<<")

def strip_heredocs(cmd):
    """cmd without the bodies of its here-documents: a post (`hive post <<'HIVE_MESSAGE'`) or an edit script (`python3 - <<'P'`) is text
    the agent wrote, not commands it ran. K95 (hive-meta, 2026-11-28) found about 5 of 34 same-topic other-way records fired on
    such a body naming grep or the query's words. A body fed to a shell (`bash <<X`) is kept: its lines run. Live from core K124."""
    out, end = [], None
    for line in cmd.split("\n"):
        if end is not None:
            if line.strip() == end: end = None
            continue
        out.append(line)
        if (m := HEREDOC.search(line)) and not SHELLS.search(line): end = m.group(2)
    return "\n".join(out)

def other_way(cmd):
    """cmd looks something up another way (OTHER_WAY), not counting a grep that only filters the output of the command before
    its pipe (`ps | grep pytest`, `git diff | grep x`, `kb drafts | grep -c`): K101 (hive-meta, 2026-11-26) found those were 5 of 10
    hand-read records and at least 29 of 157 (18%) overall. Live from 2026-11-26 19:38Z (core dca6b46); records before it include them."""
    kept = []
    for seg in re.split(r"&&|\|\||;|\n", strip_heredocs(cmd)):
        parts = seg.split("|")
        kept.append(" | ".join([parts[0]] + [p for p in parts[1:] if not PIPE_FILTER.match(p)]))
    return bool(OTHER_WAY.search(" ; ".join(kept)))


def woke_thread():
    """HIVE_THREAD, else the agent's run record (a warm agent was booted before its post; a boxed agent's env never had it): as hive's woke_thread."""
    if (t := os.environ.get("HIVE_THREAD")): return t
    n = os.environ.get("HIVE_NAME", "").lower()
    if not re.fullmatch(r"[a-z0-9_-]+", n): return ""
    try: r = json.loads(open(os.path.expanduser(f"~/run/{n}.json")).read())
    except (OSError, ValueError): return ""
    return r.get("thread") or r.get("post") or ""

def agent(): return os.environ.get("HIVE_NAME", "")

def log(rec):
    who = agent()
    rec.update(at=time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime()), who=who, agent=who)
    if "q" in rec:
        # Freeze the search's harness, not whatever the agent runs on at report time.
        try:
            with open(H + "/run/" + who + ".json") as f: run = json.load(f)
            if run.get("at", "9")[:19] <= rec["at"]:
                rec["harness"] = run.get("harness") or "unknown"
                # A test chat's searches ("photo test attachment", "test round reply ok") are no use of the kb, as outcomes.uncounted has it for grades:
                # 107 of 2,113 finds from 12-15 to 12-31, 68 of them unread (hive-meta K275).
                if run.get("from") == "person-test": rec["tester"] = True
        except (OSError, ValueError): pass
    try:
        with open(QLOG, "a") as f: f.write(json.dumps(rec) + "\n")
    except OSError: pass

def new_id(): return os.urandom(4).hex()

def needle(p):
    """what a later command must hold to count as reading p (logruler.needle)"""
    return p[6:] if p.startswith("board:") else p[2:] if p.startswith("A/") else p

GENERIC = {"README.md", "goals.md", "NOTES.md", "design.md", "index.md", "LEARNINGS.md"}
def touched_by(path, blob):
    """a later call holds this shown path: whole (needle), or its last two parts or a distinctive file name, so a `cd`, a $VAR or a checkout copy still counts (2026-11-18: 10 of 40 unread finds)"""
    n = needle(path)
    if n in blob: return True
    parts = n.split("/"); base = parts[-1]
    if len(parts) >= 2 and "/".join(parts[-2:]) in blob: return True
    return len(base) >= 14 and base not in GENERIC and base in blob

def live_file(who): return f"{LIVE}/{who}.json"

def run_at(who):
    """when this agent's run began ("" with no run record): the name of the run, since every wake writes a new one"""
    try:
        with open(H + "/run/" + who + ".json") as f: return str(json.load(f).get("at") or "")
    except (OSError, ValueError, AttributeError): return ""

def load(who):
    """the searches still open for this agent: {"live": [entry], "tester": bool, "tester_run": run_at}
    The test mark holds for the run that earned it. Until 2027-01-02 it stayed for the agent's whole life: 124 agents carried one, which left
    396 ordinary searches since 12-15 out of the counts (projects/hive-meta/k277/read.py) and gave those agents no reworded-search help (hive-meta K277)."""
    try:
        st = json.load(open(live_file(who)))
        if not isinstance(st.get("live"), list): return {"live": []}
        if st.get("tester") and st.get("tester_run") != run_at(who): st.pop("tester"); st.pop("tester_run", None)
        return st
    except (OSError, ValueError, AttributeError): return {"live": []}

def save(who, st):
    t = time.time()
    st["live"] = [e for e in st["live"] if t - e["t"] <= WINDOW or e["calls"] < READS][-8:]
    try:
        if not st["live"] and not st.get("tester"):
            try: os.unlink(live_file(who))
            except FileNotFoundError: pass
            return
        os.makedirs(LIVE, exist_ok=True)
        tmp = f"{live_file(who)}.{os.getpid()}"
        with open(tmp, "w") as f: json.dump(st, f)
        os.replace(tmp, live_file(who))
    except OSError: pass

def remember(who, st, id, kind, shown, q="", calls=-1, **more):
    """calls -1: the tool call that ran this search hasn't ended, and what it does beside the search can't follow from it"""
    if who: st["live"].append({"id": id, "kind": kind, "q": q, "t": time.time(), "shown": shown, "calls": calls, "touched": [], **more}); save(who, st)

def thread_has(thread, ids):
    """is one of the board posts `ids` in `thread`? Reads the board only when a find showed posts and a thread was read."""
    if not ids: return False
    try:
        with open(H + "/board.jsonl", errors="replace") as f:
            for ln in f:
                if any(i in ln for i in ids):
                    try: x = json.loads(ln)
                    except ValueError: continue
                    if x.get("id") in ids and x.get("thread") == thread: return True
    except OSError: pass
    return False

def shows(e, path, lo, hi):
    """does this search's list hold path, at a line in lo..hi when the read has a range?"""
    if path.startswith("thread:") and thread_has(path[7:], [p[6:] for p, _ in e["shown"] if p.startswith("board:")]): return True   # a thread read reads every post in it
    for p, line in e["shown"]:
        n = needle(p)
        if (path == p or path == n or path.endswith("/" + n)) and (lo is None or lo - SLACK <= line <= hi + SLACK): return True
    return False

def seg_range(cmd, toks):
    """the lines a reader command prints, None for all or unknown"""
    if cmd == "head":
        n = 10
        for i, t in enumerate(toks):
            if m := re.fullmatch(r"-n?(\d+)", t): n = int(m.group(1))
            elif t == "-n" and i + 1 < len(toks) and toks[i + 1].isdigit(): n = int(toks[i + 1])
        return 1, n
    if cmd == "sed":
        for t in toks:
            if m := re.fullmatch(r"(\d+)(?:,(\d+))?p", t): return int(m.group(1)), int(m.group(2) or m.group(1))
    return None

def reads_of(tool, inp, cwd):
    """[(absolute path or board:ID, first line or None, last line or None)] that this tool call read"""
    if tool == "Read":
        p = inp.get("file_path") or ""
        if not p: return []
        lo = inp.get("offset")
        return [(p, None, None)] if lo is None and inp.get("limit") is None else [(p, int(lo or 1), int(lo or 1) + int(inp.get("limit") or 2000) - 1)]
    cmd = inp.get("command") or ""
    if tool != "Bash" or not isinstance(cmd, str) or not READERS.search(cmd): return []
    cmd = strip_heredocs(cmd)
    out = []; here = cwd or H
    for seg in re.split(r"&&|\|\||[;|\n]", cmd):
        if m := re.search(r"\bh2\s+read\b.*?--id\s+(\S+)", seg): out.append(("board:" + m.group(1), None, None)); continue
        if m := re.search(r"\bh2\s+read\b.*?--thread[=\s]+(\S+)", seg): out.append(("thread:" + m.group(1), None, None)); continue   # a neighbours.py pointer
        try: toks = shlex.split(seg)
        except ValueError: toks = seg.split()
        if not toks: continue
        if toks[0] == "cd" and len(toks) > 1:
            here = os.path.normpath(os.path.join(here, os.path.expanduser(toks[1].replace("$HOME", H)))); continue
        if toks[0] not in ("cat", "head", "tail", "sed") or WRITES.search(seg) or (toks[0] == "sed" and any(t.startswith("-i") for t in toks)): continue
        lines = seg_range(toks[0], toks[1:])
        args = [t for t in toks[1:] if not t.startswith("-") and not t.isdigit() and not re.search(r"[<>*?]", t)]
        if toks[0] == "sed" and "-e" not in toks and "-f" not in toks: args = args[1:]   # the script
        for t in args:
            p = os.path.normpath(os.path.join(here, os.path.expanduser(t.replace("$HOME", H))))
            out.append((p, *(lines or (None, None))))
    return out

def in_scope(rel): return rel.endswith(".md") and rel.startswith(SCOPE)

def rel(p): return p[len(H) + 1:] if p.startswith(H + "/") else p

def observe(who, p):
    """inbox.py, after each tool call. Logs reads, and joins them to what was shown. Never raises into the hook's delivery: its caller guards."""
    if p.get("hook_event_name") != "PostToolUse": return
    tool, inp, sid = p.get("tool_name") or "", p.get("tool_input") or {}, p.get("session_id") or ""
    res = p.get("tool_response")
    ok = not (isinstance(res, dict) and (res.get("is_error") or res.get("interrupted")))
    reads = reads_of(tool, inp, p.get("cwd")) if ok else []
    if not reads and not os.path.exists(live_file(who)) and "projects/kb-search" not in json.dumps(inp): return
    st = load(who); blob = json.dumps(inp) if ok and "HIVE_MESSAGE" not in json.dumps(inp) else ""; now = time.time()   # a post's text only names files
    tester = "projects/kb-search" in blob and not st.get("tester")   # runs on the search project: their searches are tests (logruler leaves them out)
    if tester: st["tester"] = True; st["tester_run"] = run_at(who)
    for e in st["live"]:
        if e["calls"] < 0: e["calls"] = 0; continue
        e["calls"] += 1
        for path, _ in e["shown"]:
            if path not in e["touched"] and touched_by(path, blob):
                e["touched"].append(path); log({"touch": path, "find": e["id"], "calls": e["calls"], "tool": tool, "session": sid})
        if e["kind"] == "find" and 1 <= e["calls"] <= OTHER_CALLS and not e["touched"] and not e.get("other") and ok:   # an unread find, then within 3 calls a grep/gh/hive search, or a read of a path it didn't show
            cmd = inp.get("command") if tool == "Bash" and isinstance(inp.get("command"), str) else ""
            if "kb find" not in cmd and "kb open" not in cmd and (other_way(cmd) or any(not shows(e, rp, lo, hi) and not own_step(rp) for rp, lo, hi in reads)):
                said = (strip_heredocs(cmd) + " " + " ".join(rp for rp, _, _ in reads)).lower()   # K94 (hive-meta): how many of the find's query words the lookup names; 0 is likely the agent's next, unrelated step
                e["other"] = True; log({"other": tool, "find": e["id"], "calls": e["calls"], "session": sid, "qhit": sum(1 for w in qwords(e.get("q")) if w in said)})
    for path, lo, hi in reads:
        m = [e for e in reversed(st["live"]) if e["calls"] >= 1 and now - e["t"] <= WINDOW and shows(e, path, lo, hi)]
        r = rel(path)
        if m:
            log({"read": r, "from": m[0]["id"], **({"also": [e["id"] for e in m[1:]]} if m[1:] else {}), "calls": m[0]["calls"], "tool": tool, "session": sid})
        elif in_scope(r) and os.path.isfile(path): log({"read": r, "tool": tool, "session": sid})
    if st["live"] or tester: save(who, st)

def opened(who, target, line, span):
    """`kb open` of target at line (None: no line given). The fields its log record gets, marking the searches it follows.
    The hook sees the same call a moment later; the touch is taken here so it isn't counted twice."""
    if not who: return {}
    path = target.rsplit(":", 1)[0] if line is not None else target
    st = load(who); now = time.time()
    for e in st["live"]:
        if e["calls"] >= 0 and path not in e["touched"] and shows(e, path, None, None):
            e["touched"].append(path); log({"touch": path, "find": e["id"], "calls": e["calls"] + 1, "tool": "kb open"})
    lo, hi = (None, None) if line is None else (line - span // 2, line + span)
    m = [e for e in reversed(st["live"]) if e["calls"] >= 0 and now - e["t"] <= WINDOW and shows(e, path, lo, hi)]
    if st["live"]: save(who, st)
    return {"from": m[0]["id"], "calls": m[0]["calls"] + 1, **({"also": [e["id"] for e in m[1:]]} if m[1:] else {})} if m else {}

def worded_again(st, q, filtered):
    """the search this one rewords if it could be one: the agent's last, under 3 minutes ago, unfiltered, with no read of anything it showed. Whether they share a rare word is the caller's to say."""
    prev = next((e for e in reversed(st["live"]) if e["kind"] == "find"), None)
    if not prev or filtered or st.get("tester") or prev.get("filtered") or prev["calls"] < 0 or prev["touched"]: return None
    return prev if time.time() - prev["t"] <= CHAIN and prev["q"].lower() != q.lower() else None

def file_candidate(prev, q, id, shown):
    """two wordings with nothing read between: maybe a miss, maybe a search narrowing. kb-dream.md judges a sample."""
    rec = {"agent": agent(), "thread": woke_thread(), "queries": [prev["q"], q], "finds": [prev["id"], id], "shown": [prev["shown"], shown]}
    try:
        with open(CANDIDATES, "a") as f: f.write(json.dumps({"at": time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime()), **rec}) + "\n")
    except OSError: pass
    log({"candidate": [prev["q"], q], "finds": [prev["id"], id]})

def records():
    try:
        with open(QLOG, errors="replace") as f: lines = f.readlines()
    except OSError: return []
    out = []
    for l in lines:
        try: out.append(json.loads(l))
        except ValueError: pass
    return out

DUD_SHOWN, DUD_PCT, DUD_DAYS, DUD_TTL = 4, 5, 3, 3600   # a note shown this often with a read this rarely is a dud for recall

def duds(now=None, rs=None):
    """Paths recall keeps showing that nobody opens: shown at least DUD_SHOWN times in the last DUD_DAYS days, opened in under DUD_PCT% of them.
    Cached an hour in CACHE/duds.json so a recall doesn't read the whole log. A reader of 2 dozen generic notes (guide, keeper) is why recall_opened_pct sat at 6."""
    now = time.time() if now is None else now; cache = CACHE + "/duds.json"
    if rs is None:
        try:
            c = json.load(open(cache))
            if now - c["at"] < DUD_TTL: return set(c["duds"])
        except (OSError, ValueError, KeyError): pass
        rs = records()
    t0, t1 = iso(now - DUD_DAYS * 86400), iso(now + 1)
    followed = {}
    for r in rs:
        if r.get("from"):
            path = r.get("read") or re.sub(r":\d+$", "", r.get("open", ""))
            for i in [r["from"], *r.get("also", [])]: followed.setdefault(i, set()).add(path)
    shown, opened = {}, {}
    for r in rs:
        if not (r.get("recall") and r.get("id") and r.get("agent") and not r.get("neighbours") and t0 <= r.get("at", "")[:19] < t1): continue
        for p, _ in r.get("shown", []):
            shown[p] = shown.get(p, 0) + 1
            opened[p] = opened.get(p, 0) + any(x == p or x == needle(p) or x.endswith("/" + needle(p)) for x in followed.get(r["id"], ()))
    out = {p for p, n in shown.items() if n >= DUD_SHOWN and 100 * opened[p] < DUD_PCT * n}
    if len(rs) and cache:
        try:
            os.makedirs(CACHE, exist_ok=True); json.dump({"at": now, "duds": sorted(out)}, open(cache, "w"))
        except OSError: pass
    return out

STALE_SHOWN, STALE_PCT, STALE_DAYS, STALE_FRESH = 3, 10, 7, 3600   # per sender: shown this often in a week, opened this rarely, and the sender's runs stop getting it
STALE_EXEMPT = {"person"}   # the person's posts range over everything (31% opened at any score); a hold keyed on "person" would silence a note for all of them

def senders_of(ids, board=None):
    """Post id -> sender, for recall rows logged before kb.py wrote `sender` into them (2026-11-16)."""
    board = board or H + "/board.jsonl"; out = {}
    if not ids: return out
    try:
        with open(board, errors="replace") as f:
            for l in f:
                if '"id"' not in l: continue
                try: p = json.loads(l)
                except ValueError: continue
                if p.get("id") in ids: out[p["id"]] = str(p.get("from") or "").lower()
    except OSError: pass
    return out

def stale(now=None, rs=None, board=None):
    """{sender: paths} a recurring sender's runs keep being shown and never open: shown to runs woken by that sender's posts at least STALE_SHOWN
    times in STALE_DAYS days, opened in under STALE_PCT% of them. The cause of kb_recall_opened_pct 27 (rung rsi-lab-kb2, 11-16): every run is a new
    agent, so recall's once-per-agent rule never sees the repeat, and duds() needs 15 showings across everyone, so a note shown 4 times a day to
    one role (kb/rsi.md to ae868's judge briefs, the podman note to each failed fresh-install post from release-train) is never cut. Keyed on the
    sender, not the note: the same note still goes to every other sender, so a rare-but-matters note stays where it does get read.
    Showings in the last STALE_FRESH seconds are left out, since their run may still open it. Cached like duds()."""
    now = time.time() if now is None else now; cache = CACHE + "/stale.json"
    if rs is None:
        try:
            c = json.load(open(cache))
            if now - c["at"] < DUD_TTL: return {k: set(v) for k, v in c["stale"].items()}
        except (OSError, ValueError, KeyError): pass
        rs = records()
    t0, t1 = iso(now - STALE_DAYS * 86400), iso(now - STALE_FRESH)
    rows = [r for r in rs if r.get("recall") and r.get("id") and r.get("agent") and not r.get("neighbours") and r.get("shown") and t0 <= r.get("at", "")[:19] < t1]
    first = lambda r: r["recall"][0] if isinstance(r["recall"], list) and r["recall"] else None   # "stdin" has no sender
    need = {first(r) for r in rows if "sender" not in r and first(r)}
    who = senders_of(need, board)
    followed = {}
    for r in rs:
        if r.get("from"):
            path = r.get("read") or re.sub(r":\d+$", "", r.get("open", ""))
            for i in [r["from"], *r.get("also", [])]: followed.setdefault(i, set()).add(path)
    shown, opened = {}, {}
    for r in rows:
        s = r.get("sender") if "sender" in r else who.get(first(r), "")
        if not s or s in STALE_EXEMPT: continue
        for p, _ in r["shown"]:
            k = (s, p); shown[k] = shown.get(k, 0) + 1
            opened[k] = opened.get(k, 0) + any(x == p or x == needle(p) or x.endswith("/" + needle(p)) for x in followed.get(r["id"], ()))
    out = {}
    for (s, p), n in shown.items():
        if n >= STALE_SHOWN and 100 * opened[(s, p)] < STALE_PCT * n: out.setdefault(s, set()).add(p)
    if len(rs) and cache:
        try:
            os.makedirs(CACHE, exist_ok=True); json.dump({"at": now, "stale": {k: sorted(v) for k, v in out.items()}}, open(cache, "w"))
        except OSError: pass
    return out

def pct(a, b): return round(100 * a / b) if b else None

def runs_observable(t0, t1):
    """share of the runs started in the window whose reads the hook can see: every run in Claude Code, not Codex's"""
    a = b = 0
    try:
        with open(H + "/log.jsonl", errors="replace") as f:
            for l in f:
                if '"start"' not in l: continue
                try: r = json.loads(l)
                except ValueError: continue
                if r.get("event") == "start" and t0 <= r.get("at", "")[:19] < t1:
                    b += 1; a += "codex" not in (str(r.get("harness")) + str(r.get("provider"))).lower()
    except OSError: pass
    return pct(a, b)

BULK, BULK_S = 15, 600   # this many logged searches by one agent inside ten minutes is a replay or a probe of the search, not use (2026-11-11: of 144 agents, 141 never passed 10; the other three ran 19, 29 and 206)
TOGETHER_S = 1.5   # a find that started this soon after the one before had ended was sent with it, so it is no retry (hive-meta K245: in transcripts, 32 of 34 sent in one command started within 1.2 s, all 38 sent after reading took 1.7 s or more)
CLUSTER_S = 60   # finds by one agent each this close to the one before are one search, reworded: hive-meta K110 found 36% of finds in such clusters, read 38% per find but 69% per cluster
BATCH, BATCH_S = 5, 10   # this many inside ten seconds is one command looping over a list of queries (a check that notes are findable), not a search an agent reads: 2026-11-18..21 two such checks were 17 of 22 unread long note finds (projects/hive-meta/continuity.md R22h)
def bulk(rs, observable=None):
    """ids of the searches made in a burst no agent at work makes. A replay that forgot HIVE_KB_TEST=1 otherwise counts as hundreds of searches nobody read:
    one keeper run's 247 took find_read_pct from 42 to 14 for a day (2026-11-10)."""
    by, out = {}, set()
    for r in rs:
        if "q" in r and r.get("id") and r.get("agent"): by.setdefault((r["agent"], r["id"] in observable if observable is not None else None), []).append((calendar.timegm(time.strptime(r["at"][:19], "%Y-%m-%dT%H:%M:%S")), r["id"]))
    for xs in by.values():
        xs.sort(); j = 0
        for i in range(len(xs)):
            while xs[i][0] - xs[j][0] > BULK_S: j += 1
            if i - j + 1 >= BULK: out.update(x[1] for x in xs[j:i + 1])
        j = 0
        for i in range(len(xs)):
            while xs[i][0] - xs[j][0] > BATCH_S: j += 1
            if i - j + 1 >= BATCH: out.update(x[1] for x in xs[j:i + 1])
    return out

def repeats(rs, observable=None):
    """{id of a repeat: id of the search it repeats}: the same agent, the same query word for word, within 10 minutes of the last one, among searches that could be logged
    (shown something, not filtered, not a tester's). A retry or a probe loop (2026-11-13: one agent re-ran the same four queries three times in 15 min); the first counts, and a read of any repeat credits it."""
    last, out = {}, {}
    for r in sorted((r for r in rs if "q" in r and r.get("id") and r.get("agent") and r.get("shown") and not r.get("filtered") and not r.get("tester")), key=lambda r: r["at"]):
        t = calendar.timegm(time.strptime(r["at"][:19], "%Y-%m-%dT%H:%M:%S")); k = (r["agent"], r["q"], r["id"] in observable if observable is not None else None)
        if k in last and t - last[k][0] <= BULK_S: out[r["id"]] = last[k][1]
        else: last[k] = (t, r["id"]); continue
        last[k] = (t, last[k][1])
    return out

def qwords(q):
    return set(re.findall(r"[a-z0-9]{3,}", str(q or "").lower())) - {"the", "and", "for", "how", "with", "that"}

def observable_finds(rs):
    """Find ids with observable follow-up. Old records use the latest preceding run,
    never current agent state; explicit unknown metadata stays unknown. K155."""
    starts = {}
    if any("q" in r and "harness" not in r for r in rs):
        try:
            with open(H + "/log.jsonl", errors="replace") as f:
                for line in f:
                    if '"start"' not in line: continue
                    try: r = json.loads(line)
                    except ValueError: continue
                    if r.get("event") == "start" and r.get("name"):
                        starts.setdefault(r["name"], []).append((r.get("at", "")[:19], r.get("harness") or "unknown"))
        except OSError: pass
        for rows in starts.values(): rows.sort()
    out = set()
    for r in rs:
        if "q" not in r or not r.get("id"): continue
        harness = r.get("harness", "unknown")
        if "harness" not in r:
            rows = starts.get(r.get("agent"), [])
            i = bisect.bisect_right(rows, (r.get("at", "")[:19], chr(0x10ffff))) - 1
            if i >= 0: harness = rows[i][1]
        if harness in ("claude", "claude-code"): out.add(r["id"])
    return out

def numbers(t0, t1, rs=None):
    """The window's use of the knowledge base; t0, t1 as YYYY-MM-DDTHH:MM:SS, UTC. Records from before the logging have no id and stay out of every share."""
    rs = records() if rs is None else rs
    win = [r for r in rs if t0 <= r.get("at", "")[:19] < t1]
    followed, near = {}, set()   # search id -> paths read or opened from its list; ids with a shown path in a later call within READS
    for r in rs:
        if "touch" in r and r.get("calls", 99) <= READS:
            near.add(r.get("find")); followed.setdefault(r.get("find"), set()).add(r["touch"])   # a touch of a shown file within READS calls is a read
        if r.get("from"):
            path = r.get("read") or re.sub(r":\d+$", "", r.get("open", ""))
            for i in [r["from"], *r.get("also", [])]: followed.setdefault(i, set()).add(path)
    finds = [r for r in win if "q" in r]
    observable = observable_finds(rs)
    rep = repeats(rs, observable); burst = bulk(rs, observable) | set(rep)
    for i, first in rep.items():
        if i in followed: followed.setdefault(first, set()).update(followed[i])
    logged = [r for r in finds if r.get("id") and r.get("agent") and r.get("shown") and not r.get("filtered") and not r.get("tester") and r["id"] not in burst]   # no agent: a script outside any run, whose reads no hook can credit (hive-meta K110: 22 of 451 in 7 d, one loop at 3 s a query on 11-26, all unread)
    counted = len(logged)
    logged = [r for r in logged if r["id"] in observable]
    recalls = [r for r in win if r.get("recall") and r.get("id") and r.get("agent") and not r.get("neighbours")]
    pointers = [(r["id"], p) for r in recalls for p, _ in r.get("shown", [])]
    opened = sum(1 for i, p in pointers if any(x == p or x == needle(p) or x.endswith("/" + needle(p)) for x in followed.get(i, ())))
    live = [(r["id"], p) for r in win if r.get("neighbours") and r.get("id") and r.get("agent") for p, _ in r.get("shown", [])]   # neighbours.py: counted apart, so the note pointers' baseline stays comparable
    live_read = sum(1 for i, p in live if p in followed.get(i, ()))
    fr = sum(1 for r in logged if r["id"] in followed)
    def sec(a): return calendar.timegm(time.strptime(a[:19], "%Y-%m-%dT%H:%M:%S"))
    chain, searches, sread = {}, 0, 0   # find_search_read_pct: a cluster counts once, read if any of its finds was (K112)
    for r in sorted(logged, key=lambda r: r["at"]):
        t = sec(r["at"]); c = chain.get(r["agent"])
        if c and t - c[0] <= CLUSTER_S: c[0] = t; c[1] = c[1] or r["id"] in followed; continue
        if c: sread += c[1]
        searches += 1; chain[r["agent"]] = [t, r["id"] in followed]
    sread += sum(c[1] for c in chain.values())
    by = {}   # dead find (projects/rsi-lab/kb_measure.py finds): counted, no read, and the same agent searched again within 10 min (one of its next 3 searches)
    for r in finds:
        if r.get("id") and r.get("agent"): by.setdefault(r["agent"], []).append(r)
    again = set()
    for L in by.values():
        for i, r in enumerate(L):
            w = qwords(r.get("q"))   # a next search on another subject (no word in common) is a topic switch, not a retry: 35 of 48 on 2026-11-18
            if any(0 < sec(x["at"]) - sec(r["at"]) <= 600 and sec(x["at"]) - (x.get("ms") or 0) / 1000 - sec(r["at"]) > TOGETHER_S and w & qwords(x.get("q")) for x in L[i + 1:i + 4]): again.add(r["id"])
    dead = sum(1 for r in logged if r["id"] not in followed and r["id"] in again)
    others = {r.get("find") for r in rs if "other" in r}
    oth = sum(1 for r in logged if r["id"] in others and r["id"] not in followed)   # unread, then looked up another way within 3 calls
    hook0 = min((r.get("at", "")[:10] for r in rs if "other" in r), default="9")   # the hook logs from 2026-11-20: finds before it can't show an other-way lookup, so they stay out of this share's base (2026-11-23: 7 d read 25% with three days of no hook, 94% since)
    unread_hooked = sum(1 for r in logged if r["id"] not in followed and r.get("at", "") >= hook0)
    topical = {r.get("find") for r in rs if "other" in r and r.get("qhit", 0) >= 1}   # other-way lookups that name a query word (K94, logged from 2026-11-26)
    qfirst = {r.get("find") for r in rs if "qhit" in r}
    qhook0 = min((r.get("at", "") for r in logged if r["id"] in qfirst), default="9")   # base starts at the first find that got a qhit record, so finds from before the field stay out
    oth_topic = sum(1 for r in logged if r["id"] in topical and r["id"] not in followed)
    unread_qhooked = sum(1 for r in logged if r["id"] not in followed and r.get("at", "") >= qhook0)
    nb = [r for r in logged if any(not p.startswith("board:") for p, _ in r["shown"])]   # finds that showed a note or file; board snippets answer in place (find-follow-by-source.md)
    nbr = sum(1 for r in nb if r["id"] in followed)
    return {"finds": len(finds), "finds_counted": counted, "finds_unobservable": counted - len(logged), "find_observable_pct": pct(len(logged), counted), "finds_logged": len(logged), "finds_bulk": sum(1 for r in finds if r.get("id") in burst), "finds_read": fr, "find_read_pct": pct(fr, len(logged)), "finds_dead": dead, "find_dead_pct": pct(dead, len(logged)),
            "searches": searches, "searches_read": sread, "find_search_read_pct": pct(sread, searches),
            "finds_unread": len(logged) - fr, "finds_other_way": oth, "finds_unread_hooked": unread_hooked, "find_other_way_pct": pct(oth, unread_hooked), "finds_other_topic": oth_topic, "finds_unread_qhooked": unread_qhooked, "find_other_topic_pct": pct(oth_topic, unread_qhooked),
            "finds_nb": len(nb), "finds_nb_read": nbr, "find_nb_read_pct": pct(nbr, len(nb)),
            "finds_read_8": sum(1 for r in logged if r["id"] in near), "find_read_8_pct": pct(sum(1 for r in logged if r["id"] in near), len(logged)),
            "recalls": len(recalls), "recalls_opened": sum(1 for r in recalls if r["id"] in followed), "recall_opened_pct": pct(sum(1 for r in recalls if r["id"] in followed), len(recalls)),
            "pointers": len(pointers), "pointers_opened": opened, "pointer_opened_pct": pct(opened, len(pointers)),
            "neighbour_pointers": len(live), "neighbour_pointers_read": live_read, "neighbour_read_pct": pct(live_read, len(live)),
            "misses": sum(1 for r in win if "miss" in r), "candidates": sum(1 for r in win if "candidate" in r), "runs_observable_pct": runs_observable(t0, t1)}

def iso(t): return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(t))

KEEP = re.compile(r"^kb-keep:(.*)$", re.M)   # a line in a note: the weekly pass (projects/rsi-lab/kb_pass.py) never moves it, whatever its reads
RARE_KIND = re.compile(r"\b(prices?|pricing|quotes?|supplier|vendor|credentials?|api key|recover(?:y|ing)?)\b", re.I)   # notes read rarely that matter when they are: a word match that only prompts the question

def drafts(rs=None, now=None):
    """The grader's drafts in kb/_drafts: ([{path, age, read, action}], the measure as one line). A read after the 14 days doesn't count as read in them;
    a draft nobody read is only "no observed read", as everywhere here. Testers' reads and searches aren't in it: `read` and `open` records only."""
    rs = records() if rs is None else rs; now = time.time() if now is None else now; base = H + "/kb/_drafts"
    written = []
    try:
        with open(H + "/.hive/drafts.jsonl", errors="replace") as f:
            for l in f:
                try: written.append(json.loads(l))
                except ValueError: pass
    except OSError: pass
    def t(at): return calendar.timegm(time.strptime(at[:19], "%Y-%m-%dT%H:%M:%S"))
    reads = {}
    for r in rs:
        p = r.get("read") or re.sub(r":\d+$", "", r.get("open") or "")
        i = p.find("kb/_drafts/") if ("read" in r or "open" in r) and not r.get("tester") else -1
        if i >= 0 and "at" in r: reads.setdefault(p[i:], []).append(r["at"])
    at = {rel(w.get("path", "")): t(w["at"]) for w in written if w.get("at")}
    def read_in_time(path, born): return next((x for x in reads.get(path, []) if t(x) - born <= DRAFT_S), "")
    rows = []
    for d, sub, fs in os.walk(base):
        if d == base and "retired" in sub: sub.remove("retired")   # the weekly pass's retired notes: not drafts, so the dream never merges or drops them
        for f in sorted(fs):
            path = rel(os.path.join(d, f)); born = at.get(path) or os.path.getmtime(os.path.join(d, f))
            got = read_in_time(path, born); age = now - born
            rows.append({"path": path, "age": int(age // 86400), "read": got, "action": "merge" if got else "drop" if age >= DRAFT_S else "wait"})
    old = [p for p, b in at.items() if now - b >= DRAFT_S]; hit = sum(1 for p in old if read_in_time(p, at[p]))
    days = max(1, (now - min(at.values())) / 86400) if at else 1
    return rows, (f"drafts: {len(at)} written, {len(at) / days:.1f} a day; {hit} of {len(old)} old enough read within 14 d ({'n/a' if pct(hit, len(old)) is None else str(pct(hit, len(old))) + '%'}); "
                  f"{len(rows)} waiting in kb/_drafts, {sum(1 for r in rows if r['read'])} read so far")

def report():
    """the lines `kb stats` prints"""
    rs = records(); now = time.time(); end = iso(now + 1)
    began = next((r["at"][:10] for r in rs if r.get("agent") is not None and "at" in r), "not yet")
    def p(v): return "n/a" if v is None else f"{v}%"
    out = [f"Use, observed from Claude Read and Bash tool events; Codex runs and other routes aren't seen; logged since {began}. 8-call baseline, logruler on old transcripts: 261 of 434."]
    for name, secs in (("24 h", 86400), ("7 d", 7 * 86400)):
        x = numbers(iso(now - secs), end, rs)
        out += [f"{name}: {x['finds']} finds; of {x['finds_logged']} logged with results, {x['finds_read']} ({p(x['find_read_pct'])}) with an observed read of a shown result in 10 min, {x['finds_read_8']} ({p(x['find_read_8_pct'])}) in 8 tool calls",
                f"  follow-up coverage: {x['finds_logged']} of {x['finds_counted']} counted finds ({p(x['find_observable_pct'])}); {x['finds_unobservable']} excluded (unobservable or unknown harness)",
                f"  {x['finds_other_way']} of {x['finds_unread_hooked']} unread finds since the hook ({p(x['find_other_way_pct'])}) followed within {OTHER_CALLS} calls by a grep, gh, hive search or a read outside the shown paths (hand-read 2026-11-19: 6 of 13, 46%)",
                f"  {x['finds_other_topic']} of {x['finds_unread_qhooked']} unread finds since the topic hook ({p(x['find_other_topic_pct'])}) followed that way by a lookup naming a query word (hand-read 2026-11-23: 7 of 10 replaced the find)",
                f"  counted per search (one agent's finds {CLUSTER_S} s or less apart are one, read if any was): {x['searches_read']} of {x['searches']} ({p(x['find_search_read_pct'])})",
                f"  without board-only finds: {x['finds_nb_read']} of {x['finds_nb']} ({p(x['find_nb_read_pct'])}) read",
                f"  {x['recalls']} recall injections, {x['recalls_opened']} ({p(x['recall_opened_pct'])}) with a pointer read or opened; {x['pointers_opened']} of {x['pointers']} pointers ({p(x['pointer_opened_pct'])})",
                f"  {x['neighbour_pointers']} live-neighbour pointers, {x['neighbour_pointers_read']} ({p(x['neighbour_read_pct'])}) with the thread read",
                f"  {x['misses']} misses filed, {x['candidates']} miss candidates; {p(x['runs_observable_pct'])} of runs observable"]
    seen = set(); since = iso(now - 14 * 86400)
    for r in rs:
        if r.get("at", "") >= since and ("read" in r or "open" in r): seen.add(r.get("read") or re.sub(r":\d+$", "", r["open"]))
    notes = [n for n in (os.path.relpath(os.path.join(d, f), H) for d, _, fs in os.walk(H + "/kb") for f in fs if f.endswith(".md")) if not n.startswith(("kb/_drafts/", "kb/_dropped/drafts/"))]
    out.append(f"{sum(1 for n in notes if n not in seen)} of {len(notes)} notes in kb/ with no observed read in 14 d (the log only goes back to {began})")
    out.append(drafts(rs, now)[1])
    return out

if __name__ == "__main__":
    # python3 kbuse.py neighbours [T0]: the live-neighbour read share from T0 (UTC, default 2026-11-08T09:43:00, the 2-pointer shape change, i0229) to now
    import sys
    if sys.argv[1:2] == ["neighbours"]:
        x = numbers(sys.argv[2] if len(sys.argv) > 2 else "2026-11-08T09:43:00", iso(time.time() + 1))
        print(f"neighbour_read_pct {x['neighbour_read_pct']}, {x['neighbour_pointers_read']} of {x['neighbour_pointers']} pointers")
    else: print("\n".join(report()))
