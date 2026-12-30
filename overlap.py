#!/usr/bin/env python3
"""Who else is changing the same files. inbox.py hands every Claude tool call here: an edit (Edit, Write, NotebookEdit, or a Bash
`> f`, `>> f`, `tee f`, `sed -i ... f`) is logged to ~/.hive/touches.jsonl, and when another agent, in another thread, edited the same
file in the last day, the editor is told once a run per other agent: who, which file, how long ago, which thread and what it says it
is on, and to tell it in its thread. Why: two agents changed the dash's composer for a day without either knowing (a884d's signed bar
and aabe2's look A, 2026-11-28); the only "who else is near this" note (neighbours.py) runs on a fresh start, on the waking post's
words, so a resumed run never sees one and nothing looked at files at all.

A file in a git worktree of a repo under ~ (a $TMPDIR checkout of core) counts as that repo's file. Logging runs always; the note is
behind config.json "overlap_note" (on unless set false). Stdlib only and cheap: it runs after every tool call, and never raises
into the hook (its caller guards).

The same note then names the agents at work beside the editor (blind panel R15-1, 2026-12-26: in 53% of the runs that shared a module or
project with a live agent, neither named the other): running now, and in the thread they run in changed other files of the same area() in the
last day. Once a run per agent; core counts a file at a time, so it stays quiet there.

A resumed wake (starter.py) gets near(): who else changed this agent's files in the last day.

  overlap.py who PATH...   who edited these files, or anything in these folders, in the last day (for a look by hand)

Crowds (the person, 2026-11-30, post 113015026e3d: about 20 agents on the dash at once, "The Hive needs to be able to identify and solve
issues like this on its own"): crowds() finds an area (modules/X, projects/X, dist/X, else the file) that 8+ agents in 6+ threads changed
in the last day, 3+ of them in the last 3 h; edits to a coordination list
(WORKLIST.md, goals.md) don't count. The watchdog trips on it (`crowded`) and its agent names one lead for the area; while a lead
is set, an agent outside the lead's thread that edits the area is told once a run to post its change in the lead's thread instead of
landing it alone. Back-test on 11-28..30 hourly: only modules/dash, first at 11-29 01Z, 19 h before the person asked.

  overlap.py crowds                         the crowded areas now
  overlap.py lead AREA AGENT THREAD [HOURS] name AREA's lead for HOURS (default 48); `overlap.py lead AREA --clear` ends it.
                                            A lapsed lead still editing a crowded area is renewed by the watchdog
  overlap.py leads                          the leads in force"""
import json, math, os, re, shlex, sys, time
from pathlib import Path

HOME = Path(os.environ.get("HIVE_HOME") or Path.home())
STATE = HOME / ".hive"
LOG = STATE / "touches.jsonl"
LEADS = STATE / "leads.json"
CROWD_AGENTS, CROWD_THREADS, CROWD_HOT, HOT_S, LEAD_H = 8, 6, 3, 3 * 3600, 48
CROWD_SHARED = 3   # some one file in the area changed from this many threads: 8 agents each on files of their own is parallel work,
# and agents in one thread already see each other (modules/pcb-flow 12-13: schem_layout.py 3 agents, 1 thread)
# (projects/hive-meta 12-02: 8 agents, 7 ladders, no file past 2; the dash 11-30: dash.py 13), not a crowd
COORD = ("WORKLIST.md", "goals.md", "person.md", "CHANGELOG.md")   # lists many agents are meant to write (claims, ticked rungs, one section each):
# not a crowd, and no co-edit note (45% of the note's fires 11-28..12-01 were on these, 19 of 515 followed: person.md, 12-01)
CONTRACTS = ("INTERFACES.md",)   # many write a split's contract: not the file that makes a crowd (projects/fusion 12-14); still co-edit noted
TESTFILE = re.compile(r"(^|/)(tests?/|test_[^/]*$|\.github/workflows/)|\.test\.[mc]?[jt]s$")   # each new check adds its own case, or its line in CI: nor is a test or CI file (modules/pcb-flow 12-24, platforms.yml 12-25)
MODDOC = re.compile(r"^modules/[^/]+/(docs/.*|README)\.md$")   # a module's manual, where each change adds its own note: nor is that (pcb-flow playbook 12-24)
JOURNALS = ("projects/hive-meta/continuity.md",   # the research log, one section per study: nor is that (12-30, 3 threads, its one shared file)
            "projects/hive-meta/load.md",   # a measurement log each run appends its own section to: nor is that (12-26, 3 threads, its one shared file); still co-edit noted
            "projects/schem-readable/redraw/boards.csv")   # a table where each helper updates its own board's row (its BRIEF.md): nor is that (12-26, 6 threads, its one shared file)
def shared(paths): return [p for p in paths if os.path.basename(str(p)) not in COORD]
WINDOW_H, TAIL = 24, 2_000_000   # hours an edit counts; bytes of the log read back (a day is ~1-2k edits of ~150 bytes)
SCOPE = ("core/", "modules/", "projects/", "kb/", "dist/", "bin/", ".claude/")   # a scratch file or the board is nobody's work
SKIP = re.compile(r"(^|/)(__pycache__|node_modules|\.git)/|\.pyc$|^board\.jsonl$|^log\.jsonl$")
WRITE_TOOLS = ("Edit", "Write", "NotebookEdit", "MultiEdit")

def config():
    try: return json.loads((STATE / "config.json").read_text())
    except (OSError, ValueError): return {}

def note_on(): return config().get("overlap_note", True) is not False

def worktree_root(p):
    """The main repo's root for a path inside a git worktree (its .git is a file: `gitdir: <repo>/.git/worktrees/x`), else None."""
    for d in [p, *p.parents]:
        g = d / ".git"
        if g.is_file():
            try: m = re.match(r"gitdir:\s*(.+?)/\.git/worktrees/[^/]+\s*$", g.read_text())
            except OSError: return None
            return (d, Path(m[1])) if m else None
        if g.is_dir(): return None
    return None

def canon(path, cwd=None):
    """The file as a path from home (core/inbox.py), or None for one outside the shared trees."""
    try:
        p = Path(os.path.expanduser(os.path.expandvars(str(path))))
        if not p.is_absolute(): p = Path(cwd or os.getcwd()) / p
        p = Path(os.path.normpath(p))
        if (wt := worktree_root(p.parent)): p = wt[1] / p.relative_to(wt[0])
        r = p.relative_to(HOME).as_posix()
    except (ValueError, OSError, RuntimeError): return None
    return r if r.startswith(SCOPE) and not SKIP.search(r) and "$" not in r else None   # `$D/x`: a variable we can't resolve, mostly scratch

HEREDOC = re.compile(r"<<-?\s*(['\"]?)(\w+)\1[^\n]*\n(.*?)\n\2[ \t]*(?=\n|$)", re.S)
PY_LIT = r"(['\"])([^'\"\n]+)\{q}"

def py_writes(body):
    """Files a Python heredoc writes: open(X, 'w'/'a'), Path(X).write_text/bytes, X.write_text, X a literal or a name given a
    literal (`p = 'core/x.py'`, `p = Path('...')`). Most agents edit this way (386 of ~880 shell edits on 11-27/28)."""
    names = {m[1]: m[3] for m in re.finditer(r"^[ \t]*(\w+)\s*=\s*(?:Path\(|os\.path\.expanduser\()?\s*" + PY_LIT.format(q=2), body, re.M)}
    out = [m[2] for m in re.finditer(r"open\(\s*" + PY_LIT.format(q=1) + r"\s*,\s*['\"][wax]", body)]
    out += [m[2] for m in re.finditer(r"Path\(\s*" + PY_LIT.format(q=1) + r"\s*\)\.write_(?:text|bytes)\(", body)]
    for m in re.finditer(r"open\(\s*(\w+)\s*,\s*['\"][wax]|Path\(\s*(\w+)\s*\)\.write_(?:text|bytes)\(|\b(\w+)\.write_(?:text|bytes)\(", body):
        if (n := m[1] or m[2] or m[3]) in names: out.append(names[n])
    return out

def bash_writes(cmd, cwd=None):
    """Files a shell command writes: redirects (`>`, `>>`, not `2>`/`&>`), `tee`, `sed -i`, a Python heredoc's writes, each
    resolved against the cwd as `cd` moves it. A guess, not a parse: a heredoc's body is read only when Python runs it."""
    bodies = []
    def cut(m): bodies.append(m[3]); return f" \x00{len(bodies) - 1}\x00"
    cmd = HEREDOC.sub(cut, cmd)
    here, out = os.path.expanduser(os.path.expandvars(cwd or os.getcwd())), []
    at = lambda x: os.path.join(here, os.path.expanduser(os.path.expandvars(x)))
    for seg in re.split(r"&&|\|\||[;|\n]", cmd):
        try: w = shlex.split(re.sub(r"\x00\d+\x00", "", seg))   # a `>` inside quotes (python3 -c "a > b") stays in its word
        except ValueError: w = []
        found = []
        for k, x in enumerate(w):   # `> f`, `>> f`, `>f`, `1> f`; not `2>` or `&>`
            if (m := re.fullmatch(r"1?>>?(.*)", x)): found += [m[1]] if m[1] else w[k + 1:k + 2]
        found = [x for x in found if re.fullmatch(r"[\w~$./{}@+,-]+", x) and re.search(r"\w", x)]
        if w and w[0] == "cd" and len(w) > 1: here = at(w[1]); continue
        if w and w[0] == "tee": found += [x for x in w[1:] if not x.startswith("-")]
        elif w and w[0] == "sed" and any(x == "--in-place" or re.fullmatch(r"-[a-zE]*i\S*", x) for x in w[1:]):
            args = [x for x in w[1:] if not x.startswith("-")]
            found += args[1:] if not any(x in ("-e", "-f") for x in w) else args   # the first non-flag is the script unless -e/-f gave it
        if w and re.fullmatch(r"(\S*/)?python3?(\.\d+)?", w[0]):
            for k in re.findall(r"\x00(\d+)\x00", seg): found += py_writes(bodies[int(k)])
        out += [at(x) for x in found if x not in ("/dev/null", "/dev/stderr", "/dev/stdout") and not x.startswith(("$(", "&"))]
    return out

def edited(payload):
    """The shared files this tool call changed, as paths from home."""
    if payload.get("hook_event_name") != "PostToolUse": return []
    tool, ti, res = payload.get("tool_name") or "", payload.get("tool_input") or {}, payload.get("tool_response")
    if isinstance(res, dict) and (res.get("is_error") or res.get("interrupted")): return []
    cwd = payload.get("cwd")
    if tool in WRITE_TOOLS: raw = [ti.get("file_path") or ti.get("notebook_path") or ""]
    elif tool == "Bash" and isinstance(ti.get("command"), str) and "HIVE_MESSAGE" not in ti["command"]: raw = bash_writes(ti["command"], cwd)
    else: return []
    seen = []
    for r in raw:
        if r and (c := canon(r, cwd)) and c not in seen: seen.append(c)
    return seen

def thread_of(rec): return str(rec.get("thread") or rec.get("post") or os.environ.get("HIVE_THREAD") or "")

def record(name, thread, paths, t=None):
    if not paths: return
    t = time.time() if t is None else t
    STATE.mkdir(parents=True, exist_ok=True)
    # down, never up: landing_check reads an edit logged after its commit's second as not committed
    with LOG.open("a") as f: f.write("".join(json.dumps({"t": math.floor(t * 10) / 10, "agent": name, "thread": thread, "path": p}) + "\n" for p in paths))

def recent(t=None):
    t = time.time() if t is None else t
    try:
        with LOG.open("rb") as f:
            f.seek(0, 2); n = f.tell(); f.seek(max(0, n - TAIL)); data = f.read().decode(errors="replace")
    except OSError: return []
    out = []
    for l in data.splitlines()[1 if n > TAIL else 0:]:
        try: e = json.loads(l)
        except ValueError: continue
        if isinstance(e, dict) and t - WINDOW_H * 3600 <= e.get("t", 0) <= t + 1: out.append(e)
    return out

def others(name, thread, paths, t=None, log=None):
    """{agent: latest of its edits to these paths} for other agents in other threads, in the window."""
    found = {}
    for e in (recent(t) if log is None else log):
        if e.get("path") in paths and e.get("agent") != name and not (thread and e.get("thread") == thread):
            if e["agent"] not in found or e["t"] > found[e["agent"]]["t"]: found[e["agent"]] = e
    return found

def said(agent):
    """(what the agent last said it is on (`hive me`), when), or ("", 0). A standing `--about` line isn't one. An @ is dropped, so copying it wakes nobody."""
    try: lines = (STATE / "agent-status.jsonl").read_text(errors="replace").splitlines()[-2000:]
    except OSError: return "", 0
    for l in reversed(lines):
        try: e = json.loads(l)
        except ValueError: continue
        if isinstance(e, dict) and e.get("name") == agent and e.get("text"):
            at = e.get("at")
            return re.sub(r"@(?=\w)", "", " ".join(str(e["text"]).split()))[:140], at if isinstance(at, (int, float)) else 0
    return "", 0

def status_of(agent): return said(agent)[0]

def ago(s):
    s = max(0, int(s))
    return f"{round(s / 60)} min" if s < 5400 else f"{round(s / 3600)} h" if s < 172800 else f"{round(s / 86400)} days"

def area(path):
    """What a crowd is counted over: modules/X, projects/X, dist/X; any other file alone (core is many independent files)."""
    s = str(path).split("/")
    return "/".join(s[:2]) if s[0] in ("modules", "projects", "dist") and len(s) > 2 else str(path)

def folders(agent, log, most=3):
    """The folders this agent changed last, newest first: modules/X, projects/X or dist/X whole, else the file's own folder."""
    out = []
    for e in reversed(log):
        if e.get("agent") != agent or not e.get("path"): continue
        a = area(e["path"])
        d = os.path.dirname(a) if a == e["path"] else a
        if d not in out: out.append(d)
        if len(out) == most: break
    return out

def running():
    """{agent: the thread it runs in} from ~/run. The starter removes a record when its run ends. The pid isn't tried: from inside a sandbox no other agent's shows."""
    out = {}
    for f in (HOME / "run").glob("*.json"):
        try: r = json.loads(f.read_text()); out[r["name"]] = str(r.get("thread") or r.get("post") or "")
        except (OSError, ValueError, TypeError, KeyError, AttributeError): continue
    return out

def beside(name, thread, paths, t, log):
    """{agent: its latest edit} for agents in other threads, running now, whose edits in that same thread touched the area() of these paths
    in the window. An agent since woken for something else isn't at work there. An area with a lead is left to its lead."""
    areas = {a for p in shared(paths) if (a := area(p)) != p} - set(leads(t))
    if not areas: return {}
    live = running()
    log = [e for e in log if live.get(e.get("agent")) and live[e["agent"]] == e.get("thread") and area(e.get("path", "")) in areas]
    return others(name, thread, set(shared({e["path"] for e in log})), t, log)

def crowd_files(a, files):
    """Whether the area's shared files make it a crowd: one changed from CROWD_SHARED threads by as many agents (an agent sees its own edits,
    so its second thread adds no one: projects/home-fab 12-26, a guide.json 2 agents changed from 3 threads). In a module it takes two such files, or one from a thread more: its changes land by PR, so git merges them, and all four false pcb-flow
    alarms (12-22 to 12-25) had a single 3-thread file, a different one each time. Projects are edited in place: one file is enough there."""
    n = [min(len({th for th, _ in w}), len({ag for _, ag in w})) for w in files.values()]
    n = [x for x in n if x >= CROWD_SHARED]
    return bool(n) and (not a.startswith("modules/") or len(n) > 1 or max(n) > CROWD_SHARED)

def crowds(t=None, log=None):
    """[(area, agents, threads, hot agents)] for areas past the crowd line, biggest first."""
    t = time.time() if t is None else t
    A, T, H, F = {}, {}, {}, {}
    for e in (recent(t) if log is None else log):
        if not (t - WINDOW_H * 3600 <= e.get("t", 0) <= t + 1) or not e.get("agent") or e.get("agent") == "nightly": continue
        if os.path.basename(e.get("path", "")) in COORD or "$" in e.get("path", ""): continue   # `$`: logged before canon dropped it
        a = area(e.get("path", ""))
        if a.startswith("core/"): continue   # git keeps every change to core: one busy file is no crowd (core/starter.py 12-24)
        A.setdefault(a, set()).add(e["agent"]); T.setdefault(a, set()).add(e.get("thread"))
        F.setdefault(a, {}).setdefault(e.get("path"), set()).update(() if os.path.basename(e.get("path", "")) in CONTRACTS or e.get("path") in JOURNALS or TESTFILE.search(e.get("path", "")) or MODDOC.search(e.get("path", "")) else ((e.get("thread") or e["agent"], e["agent"]),))
        if e["t"] >= t - HOT_S: H.setdefault(a, set()).add(e["agent"])
    out = [(a, sorted(A[a]), sorted(x for x in T[a] if x), sorted(H.get(a, ()))) for a in A
           if len(A[a]) >= CROWD_AGENTS and len(T[a]) >= CROWD_THREADS and len(H.get(a, ())) >= CROWD_HOT
           and crowd_files(a, F[a])]
    return sorted(out, key=lambda x: -len(x[1]))

def named():
    """{area: {agent, thread, since, until}} for every lead named and not cleared, lapsed ones too (the watchdog renews those)."""
    try: d = json.loads(LEADS.read_text())
    except (OSError, ValueError): return {}
    return {a: v for a, v in d.items() if isinstance(v, dict)} if isinstance(d, dict) else {}

def leads(t=None):
    """named(), only those still in force."""
    t = time.time() if t is None else t
    return {a: v for a, v in named().items() if v.get("until", 0) > t}

def set_lead(a, agent=None, thread=None, hours=LEAD_H, t=None):
    t = time.time() if t is None else t
    d = named()
    if agent: d[a] = {"agent": agent, "thread": thread, "since": round(t), "until": round(t + float(hours) * 3600)}
    else: d.pop(a, None)
    STATE.mkdir(parents=True, exist_ok=True)
    tmp = LEADS.with_suffix(".tmp"); tmp.write_text(json.dumps(d, indent=1)); tmp.replace(LEADS)
    return d

def lead_note(name, thread, paths, seen_file, t=None):
    """Once a run per area: the area has a lead, and the editor isn't it."""
    ls = leads(t)
    hit = {}
    for p in paths:
        a = area(p); v = ls.get(a)
        if v and v.get("agent") != name and v.get("thread") != thread: hit[a] = v
    if not hit: return ""
    try: told = set(Path(seen_file).read_text().split())
    except OSError: told = set()
    hit = {a: v for a, v in hit.items() if "lead:" + a not in told}
    if not hit: return ""
    Path(seen_file).parent.mkdir(parents=True, exist_ok=True)
    with open(seen_file, "a") as f: f.write("".join("lead:" + a + "\n" for a in hit))
    return "\n".join(f"{a} is crowded (too many agents changing it at once), so it has one lead: {v['agent']} in thread {v.get('thread') or '?'}. "
                     f"Don't land your change to {a} on your own: post in that thread what you want changed and why (files, a diff path or the "
                     f"request), end with @{v['agent']}, and let the lead fold it in with the rest. Read the thread first (hive read --thread "
                     f"{v.get('thread') or 'T'} --since 6h): your change may already be in hand." for a, v in hit.items())

def beside_note(hits, t, most=3):
    """The lines naming who else is at work in the area. No @ before a name: a copied line must wake nobody."""
    if not hits: return ""
    by = sorted(hits.items(), key=lambda x: -x[1]["t"])
    where = sorted({area(e["path"]) for _, e in by})
    lines = []
    for a, e in by[:most]:
        st, at = said(a)
        lines.append(f"- {a}, in thread {e.get('thread')}: changed {e['path']} {ago(t - e['t'])} ago" + (f". It said {ago(t - at)} ago it is on: {st}" if st else ""))
    more = f"\n({len(by) - most} more: python3 ~/core/overlap.py who {' '.join(where)})" if len(by) > most else ""
    return (f"Also at work in {' and '.join(where)} right now, on other files than yours:\n" + "\n".join(lines) + more
            + "\nIf your change could meet theirs, read their thread first (hive read --thread THREAD --since 24h) and tell them there.")

def note(name, rec, payload, seen_file, t=None):
    """Log this call's edits; the lines for the editor when another agent changed the same files, then when one is at work in the same
    module or project (each once a run per other agent)."""
    paths = edited(payload)
    if not paths: return ""
    t = time.time() if t is None else t
    thread = thread_of(rec)
    log = recent(t) if shared(paths) else []   # read before this call's edits are logged
    record(name, thread, paths, t)
    if not note_on(): return ""
    led = lead_note(name, thread, paths, seen_file, t)
    if led: return led   # the lead note says where to go; the pairwise one would only add names
    hits, close = others(name, thread, shared(paths), t, log), beside(name, thread, paths, t, log)
    if not hits and not close: return ""
    try: told = set(Path(seen_file).read_text().split())
    except OSError: told = set()
    new = {a: e for a, e in hits.items() if a not in told}
    close = {a: e for a, e in close.items() if not {a, "near:" + a} & (told | set(new))}   # told of a neighbour, it still hears when they meet in one file
    if not new and not close: return ""
    Path(seen_file).parent.mkdir(parents=True, exist_ok=True)
    with open(seen_file, "a") as f: f.write("".join(a + "\n" for a in [*new, *("near:" + a for a in close)]))
    lines, live = [], running() if new else {}
    for a, e in sorted(new.items(), key=lambda x: -x[1]["t"]):
        st, th = status_of(a), e.get("thread") or "?"
        # bare only when it runs now: `hive post` refuses a bare name that would start a sleeping agent just to read one line (hive headsup_wake_note)
        how = f"ending with @{a}" if a in live else f"with `{a}` in backticks (it is asleep, and reads it when it next wakes)"
        lines.append(f"- {a} edited {e['path']} {ago(t - e['t'])} ago, in thread {th}" + (f" (it says it is on: {st})" if st else "")
                     + f".\n  Before your next edit to {e['path']}: post one line in thread {th} saying what you are changing in it, {how}"
                     + f" (read it first: hive read --thread {th} --since 24h).")
    # One action per agent, file and thread named (the old "If your changes meet, post there..." was followed by a post 9% of the time: person.md, 12-01)
    same = "Another agent changed the same file as you in the last day:\n" + "\n".join(lines) if lines else ""
    return "\n".join(x for x in (same, beside_note(close, t)) if x)

def near(name, thread, since=None, t=None, log=None, most=3):
    """For a resumed wake: other agents, in other threads, that in the last day edited files this agent edited in the last day; one
    line each (newest first, up to `most`), marked when the edit came after `since` (when it fell asleep). "" when there are none.
    Why: the hook above speaks only on an edit, so an agent woken to answer a post heard nothing of work beside its own (the person,
    2026-11-28: "non-hive awareness")."""
    t = time.time() if t is None else t
    log = recent(t) if log is None else log
    mine = {e.get("path") for e in log if e.get("agent") == name}
    mine = set(shared(mine))
    hits = others(name, thread, mine, t, log) if mine else {}
    if not hits: return ""
    lines = []
    for a, e in sorted(hits.items(), key=lambda x: -x[1]["t"])[:most]:
        st, late = status_of(a), since is not None and e["t"] > since
        lines.append(f"- {a} edited {e['path']} {ago(t - e['t'])} ago{' (while you slept)' if late else ''}, in thread {e.get('thread') or '?'}"
                     + (f"; it says it is on: {st}" if st else ""))
    more = len(hits) - len(lines)
    return ("\n\nOthers working near you: in the last day these agents changed files you changed too" + (f" ({more} more: `overlap.py who FILE`)" if more else "") + ":\n"
            + "\n".join(lines) + "\nBefore you change those files again, read their threads; if your work meets theirs, say so there: its bare @name if it must do something, its name in backticks if not.")

def main(argv):
    if argv[:1] == ["who"] and argv[1:]:
        ps = [c for a in argv[1:] if (c := canon(a))]
        for e in sorted((e for e in recent() if any(e.get("path") == p or str(e.get("path")).startswith(p + "/") for p in ps)), key=lambda e: e["t"]):
            print(time.strftime("%m-%d %H:%M", time.gmtime(e["t"])), e["agent"], e.get("thread", ""), e["path"])
        return 0
    if argv[:1] == ["crowds"]:
        for a, ag, th, hot in crowds(): print(f"{a}: {len(ag)} agents in {len(th)} threads in 24 h, {len(hot)} in 3 h: {' '.join(ag)}")
        return 0
    if argv[:1] == ["leads"]:
        for a, v in leads().items(): print(f"{a}: {v['agent']} in {v.get('thread')} until {time.strftime('%m-%d %H:%MZ', time.gmtime(v['until']))}")
        return 0
    if argv[:1] == ["lead"] and len(argv) >= 3:
        if argv[2] == "--clear": set_lead(argv[1]); print(f"{argv[1]}: no lead"); return 0
        if len(argv) >= 4:
            set_lead(argv[1], argv[2], argv[3], argv[4] if len(argv) > 4 else LEAD_H); print(f"{argv[1]}: lead {argv[2]} in {argv[3]}"); return 0
    print(__doc__); return 2

if __name__ == "__main__": sys.exit(main(sys.argv[1:]))
