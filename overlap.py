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

A resumed wake (starter.py) gets near(): who else changed this agent's files in the last day.

  overlap.py who PATH...   who edited these files in the last day (for a look by hand)"""
import json, os, re, shlex, sys, time
from pathlib import Path

HOME = Path(os.environ.get("HIVE_HOME") or Path.home())
STATE = HOME / ".hive"
LOG = STATE / "touches.jsonl"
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
    return r if r.startswith(SCOPE) and not SKIP.search(r) else None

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
    with LOG.open("a") as f: f.write("".join(json.dumps({"t": round(t, 1), "agent": name, "thread": thread, "path": p}) + "\n" for p in paths))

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

def status_of(agent):
    """What the agent last said it is on (`hive me`), or ""."""
    try: lines = (STATE / "agent-status.jsonl").read_text(errors="replace").splitlines()[-2000:]
    except OSError: return ""
    for l in reversed(lines):
        try: e = json.loads(l)
        except ValueError: continue
        if e.get("name") == agent: return str(e.get("text") or "")[:140]
    return ""

def ago(s):
    s = max(0, int(s))
    return f"{round(s / 60)} min" if s < 5400 else f"{round(s / 3600)} h"

def note(name, rec, payload, seen_file, t=None):
    """Log this call's edits; the lines for the editor when another agent changed the same files (once a run per other agent)."""
    paths = edited(payload)
    if not paths: return ""
    t = time.time() if t is None else t
    thread = thread_of(rec)
    hits = others(name, thread, paths, t)   # read before this call's edits are logged
    record(name, thread, paths, t)
    if not hits or not note_on(): return ""
    try: told = set(Path(seen_file).read_text().split())
    except OSError: told = set()
    new = {a: e for a, e in hits.items() if a not in told}
    if not new: return ""
    Path(seen_file).parent.mkdir(parents=True, exist_ok=True)
    with open(seen_file, "a") as f: f.write("".join(a + "\n" for a in new))
    lines = []
    for a, e in sorted(new.items(), key=lambda x: -x[1]["t"]):
        st = status_of(a)
        lines.append(f"- {a} edited {e['path']} {ago(t - e['t'])} ago, in thread {e.get('thread') or '?'}" + (f" (it says it is on: {st})" if st else ""))
    return ("Another agent is changing the same files as you:\n" + "\n".join(lines) +
            f"\nRead its thread (hive read --thread {e.get('thread') if len(new) == 1 and e.get('thread') else 'T'} --since 24h). If your changes meet, post there what you are changing and end with its "
            "@name, so neither of you undoes the other's work.")

def near(name, thread, since=None, t=None, log=None, most=3):
    """For a resumed wake: other agents, in other threads, that in the last day edited files this agent edited in the last day; one
    line each (newest first, up to `most`), marked when the edit came after `since` (when it fell asleep). "" when there are none.
    Why: the hook above speaks only on an edit, so an agent woken to answer a post heard nothing of work beside its own (the person,
    2026-11-28: "non-hive awareness")."""
    t = time.time() if t is None else t
    log = recent(t) if log is None else log
    mine = {e.get("path") for e in log if e.get("agent") == name}
    hits = others(name, thread, mine, t, log) if mine else {}
    if not hits: return ""
    lines = []
    for a, e in sorted(hits.items(), key=lambda x: -x[1]["t"])[:most]:
        st, late = status_of(a), since is not None and e["t"] > since
        lines.append(f"- {a} edited {e['path']} {ago(t - e['t'])} ago{' (while you slept)' if late else ''}, in thread {e.get('thread') or '?'}"
                     + (f"; it says it is on: {st}" if st else ""))
    more = len(hits) - len(lines)
    return ("\n\nOthers working near you: in the last day these agents changed files you changed too" + (f" ({more} more: `overlap.py who FILE`)" if more else "") + ":\n"
            + "\n".join(lines) + "\nBefore you change those files again, read their threads; if your work meets theirs, say so there and end with its @name.")

def main(argv):
    if argv[:1] == ["who"] and argv[1:]:
        ps = [c for a in argv[1:] if (c := canon(a))]
        for e in sorted((e for e in recent() if e.get("path") in ps), key=lambda e: e["t"]):
            print(time.strftime("%m-%d %H:%M", time.gmtime(e["t"])), e["agent"], e.get("thread", ""), e["path"])
        return 0
    print(__doc__); return 2

if __name__ == "__main__": sys.exit(main(sys.argv[1:]))
