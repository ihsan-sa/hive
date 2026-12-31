#!/usr/bin/env python3
"""Kb notes that come up by themselves: a note that names a pattern is told to an agent when a command or a file it touches matches,
once per run and note. No agent carries these lessons from its start; each one waits in the kb until a job needs it.

The lines a note carries, anywhere in its first HEAD characters (a pattern stands in backticks):

    Shows when: `REGEX`     told right after the call. Matched against the command (a Bash call, without its heredoc bodies),
                            else against "Edit PATH", "Write PATH", "Read PATH", "WebFetch URL" or "Agent PROMPT"
    Stops when: `REGEX`     the same, before a Bash or Agent call runs: refused once a run, with the lesson. The agent judges and may
                            run it again as it stands, so this is a second look and never a ban
    Stops on script: `REGEX`  as Stops when, but matched against the whole Bash command, heredoc bodies included, and
                            the script files changed in the last day that it runs: for a lesson about what a script does
    Says: ...               the lesson in one line, at most SAY characters; without it the note's `Rule:` line is told
    Fires on: `CALL` `CALL`      calls that must match (`shownotes.py test` runs them)
    Not on: `CALL` `CALL`        calls that must not

  shownotes.py list             every note that shows, with its pattern
  shownotes.py test             run the examples
  shownotes.py match CALL       which notes this call would bring up
  shownotes.py log [DAYS]       how often each one came up, and for what

On while config.json has "shownotes": true. Everything here returns "" on any error: a broken note never stops a tool call.
"""
import collections, json, os, re, sys, time
from pathlib import Path
sys.path.append(str(Path(__file__).resolve().parent))
import plainfile  # noqa: E402

HOME = Path.home()
CORE = Path(__file__).resolve().parent
KB = Path(os.environ.get("HIVE_SHOWNOTES_KB") or HOME / "kb")
STATE = Path(os.environ.get("HIVE_SHOWNOTES_STATE") or HOME / ".hive")
HEAD, SAY, PER_CALL, FRESH_S, KEEP_S = 2500, 420, 2, 300, 4 * 86400
LONGEST = 20000   # characters of a call that are looked at: a pattern on a huge one-off script must not hold the call up
LINE = re.compile(r"^(Shows when|Stops when|Stops on script|Says|Rule|Fires on|Not on):[ \t]*(.+?)[ \t]*$", re.M)
TICKED = re.compile(r"``(.+?)``|`([^`]+)`")
HEREDOC = re.compile(r"(<<-?[ \t]*(['\"]?)([A-Za-z_][\w.-]*)\2[^\n]*\n)(.*?)(\n[ \t]*\3[ \t]*(?=\n|$)|\Z)", re.S)


def on():
    try: return json.loads((CORE / "config.json").read_text()).get("shownotes") is True
    except (OSError, ValueError): return False


CD = re.compile(r"(?:^|[;&|(\n])[ \t]*cd[ \t]+([^\s;&|)]+)")
# an interpreter, its flags, then the script file it is given
RUNS = re.compile(r"(?<![\w.-])(?:python3?|bash|sh|node)(?:[ \t]+-[\w-]+)*[ \t]+['\"]?([^\s'\";&|<>()]+\.(?:py|sh|js|mjs))(?![\w.])")
NEW_S = 86400


def ticked(s): return [a or b for a, b in TICKED.findall(s)]


def parse(text, name):
    """The note's lines as a dict, with "bad" saying what is wrong with them; None for a note that never shows."""
    got = collections.defaultdict(list)
    for k, v in LINE.findall(text[:HEAD]): got[k].append(v)
    if not (got["Shows when"] or got["Stops when"] or got["Stops on script"]): return None
    n = {"file": name, "says": " ".join(got["Says"] or got["Rule"][:1]), "bad": []}
    for key, line in (("shows", "Shows when"), ("stops", "Stops when"), ("script", "Stops on script")):
        n[key] = [p for v in got[line] for p in ticked(v)]
        if got[line] and not n[key]: n["bad"].append(f"{line}: the pattern needs backticks")
        for p in n[key]:
            try:
                if re.search(p, ""): n["bad"].append(f"{line}: matches an empty call, so it would show on everything")
            except re.error as e: n["bad"].append(f"{line}: not a regex: {e}")
    n["fires"], n["not"] = [c for v in got["Fires on"] for c in ticked(v)], [c for v in got["Not on"] for c in ticked(v)]
    if not n["says"]: n["bad"].append("no Says: or Rule: line")
    if len(n["says"]) > SAY: n["bad"].append(f"Says: is {len(n['says'])} characters, over {SAY}")
    if not n["fires"]: n["bad"].append("no Fires on: example")
    return n


def scan(kb=None):
    out = []
    for f in sorted((kb or KB).glob("*.md")):
        try:
            head = plainfile.read_text(f, f.parent.parent, head=HEAD)
        except OSError: continue
        if "hows when:" in head or "tops when:" in head or "tops on script:" in head:
            if (n := parse(head, f.name)): out.append(n)
    return out


def notes():
    """The notes that show, from a cache: read anew when the kb folder or one of these notes changed, and every FRESH_S anyway."""
    cache = STATE / "shownotes-cache.json"
    try:
        c = json.loads(cache.read_text())
        if (c["kb"] == str(KB) and c["dir"] == KB.stat().st_mtime_ns and 0 <= time.time() - c["at"] < FRESH_S
                and all((KB / f).stat().st_mtime_ns == m for f, m in c["files"].items())): return c["notes"]
    except (OSError, ValueError, KeyError, TypeError): pass
    d = KB.stat().st_mtime_ns; got = scan()
    try:
        tmp = cache.with_name(f"{cache.name}.{os.getpid()}")
        tmp.write_text(json.dumps({"kb": str(KB), "dir": d, "at": time.time(), "files": {n["file"]: (KB / n["file"]).stat().st_mtime_ns for n in got}, "notes": got}))
        tmp.replace(cache)
        for m in (STATE / "shownotes-seen").glob("*"):
            if time.time() - m.stat().st_mtime > KEEP_S: m.unlink(missing_ok=True)
    except OSError: pass
    return got


def call(payload):
    """What a pattern is matched against."""
    ti, tool = payload.get("tool_input") or {}, payload.get("tool_name") or ""
    if tool == "Bash": return HEREDOC.sub(r"\1", str(ti.get("command") or ""))[:LONGEST]
    if tool in ("Edit", "Write", "Read", "NotebookEdit"): return f"{'Edit' if tool == 'NotebookEdit' else tool} {ti.get('file_path') or ti.get('notebook_path') or ''}"
    if tool == "WebFetch": return f"WebFetch {ti.get('url') or ''}"
    if tool in ("Agent", "Task"): return f"Agent {str(ti.get('prompt') or '')[:4000]}"
    return ""


def script(payload):
    """What a `Stops on script` pattern is matched against: the command, then the start of each script file it runs that
    changed in the last NEW_S. A script written with the Write tool is not in the command, and was run unseen."""
    if payload.get("tool_name") != "Bash": return ""
    cmd = str((payload.get("tool_input") or {}).get("command") or "")[:LONGEST]
    return "\n".join([cmd, *written(cmd, str(payload.get("cwd") or HOME))])


def written(cmd, cwd):
    """The texts of the fresh script files that `cmd` runs with an interpreter (heredoc bodies aside), at most PER_CALL."""
    bare, out, seen = HEREDOC.sub(r"\1", cmd), [], set()
    dirs = [cwd, *(d.strip("'\"") for d in CD.findall(bare))]
    for word in RUNS.findall(bare):
        for d in dirs:
            path = Path(os.path.expanduser(os.path.expandvars(d)), os.path.expanduser(os.path.expandvars(word)))
            try:
                if path in seen or not path.is_file() or time.time() - path.stat().st_mtime > NEW_S: continue
                with path.open(errors="replace") as f: out.append(f.read(LONGEST))
            except OSError: continue
            seen.add(path)
            break
        if len(out) == PER_CALL: break
    return out


def hits(text, key, got=None, full=""):
    out = []
    for n in notes() if got is None else got:
        if n["bad"]: continue
        for p, t in [(p, text) for p in n[key]] + [(p, full) for p in (n.get("script", []) if key == "stops" else [])]:
            if t and (m := re.search(p, t)): out.append((n, m.group(0))); break
    return out


def tell(name, run, payload, key):
    """[says line] for the notes this call brings up that this run (or this helper of it) hasn't had yet."""
    text, out = call(payload), []
    if not text: return out
    who = re.sub(r"[^\w-]", "", f"{name}-{run}-{payload.get('agent_id') or ''}")
    for n, what in hits(text, key, full=script(payload)):
        if len(out) == PER_CALL: break
        mark = STATE / "shownotes-seen" / f"{who}-{re.sub(r'[^0-9A-Za-z-]', '', n['file'])[:120]}"
        mark.parent.mkdir(parents=True, exist_ok=True)
        try: os.close(os.open(mark, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o644))
        except FileExistsError: continue
        with (STATE / "shownotes.jsonl").open("a") as f:
            f.write(json.dumps({"at": time.time(), "name": name, "run": str(run), "note": n["file"], "how": key, "for": what[:80]}) + "\n")
        out.append(f"{n['says']} (kb/{n['file']})")
    return out


def note(name, run, payload):
    """For the hook after each call. "" when nothing matches."""
    try:
        if not name or not on(): return ""
        got = tell(name, run, payload, "shows")
        return "From the memory, because of this call: " + "\n".join(got) if got else ""
    except Exception: return ""


def before(name, run, payload):
    """For the hook before a Bash or Agent call: the text to refuse it with, once a run and note. "" lets it run."""
    try:
        if not name or not on(): return ""
        got = tell(name, run, payload, "stops")
        return ("Not run yet, for one second look. From the memory: " + "\n".join(got) +
                "\nThis asks once and is yours to judge: if the call is still right, send it again as it is.") if got else ""
    except Exception: return ""


def test(got=None):
    """What is wrong with the notes that show: a bad line, or an example that comes out the other way."""
    bad = []
    for n in scan() if got is None else got:
        bad += [f"{n['file']}: {b}" for b in n["bad"]]
        if n["bad"]: continue
        for want, exs in ((True, n["fires"]), (False, n["not"])):
            for ex in exs:
                if any(re.search(p, ex) for p in n["shows"] + n["stops"] + n["script"]) != want: bad.append(f"{n['file']}: should {'' if want else 'not '}match: {ex[:100]}")
    return bad


def main(argv):
    what, args = (argv[0] if argv else ""), argv[1:]
    if what == "list":
        for n in scan(): print(f"{n['file']}  {'stops once' if n['stops'] or n['script'] else 'shows'}: {' '.join(n['stops'] + n['script'] + n['shows'])}\n    {n['says']}" + "".join(f"\n    BAD: {b}" for b in n["bad"]))
        return 0
    if what == "test":
        bad = test(); print("\n".join(bad) or f"{len(scan())} notes, all examples right"); return bool(bad)
    if what == "match" and args:
        text = " ".join(args)
        for key in ("stops", "shows"):
            for n, m in hits(text, key, scan(), text): print(f"{key}: {n['file']} (on {m!r})")
        return 0
    if what == "log":
        since, c, ex = time.time() - 86400 * float(args[0] if args else 7), collections.Counter(), {}
        try: rows = [json.loads(l) for l in (STATE / "shownotes.jsonl").read_text().splitlines() if l.strip()]
        except OSError: rows = []
        for r in rows:
            if r["at"] >= since: c[r["note"]] += 1; ex[r["note"]] = r["for"]
        for f, k in c.most_common(): print(f"{k:4d}  {f}  (last on {ex[f]!r})")
        never = [n["file"] for n in scan() if n["file"] not in c]
        if never: print("never: " + ", ".join(never))
        return 0
    print(__doc__.split("\n\n")[3]); return 2


if __name__ == "__main__": sys.exit(main(sys.argv[1:]))
