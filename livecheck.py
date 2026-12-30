"""After an edit, say at once if a file the live web app serves no longer parses.

The dash serves modules/dash/web straight from disk, so a syntax error in one view blanks the person's page ("Reading…") until
someone notices. It happened on 11-04 (dash.py), 11-08 and 11-11 (comms.js, about 25 minutes from 06:55Z, found by a reader test). inbox.py
calls check(payload) after every tool call. It looks only at files the call could have written: an Edit/Write path, or, for Bash,
a dash file changed in the last WINDOW seconds whose name is in the command. node checks JS as a module (stdin, so `.js` isn't
read as CommonJS), Python is compiled in this process, without writing bytecode. Cheap (no files, no node) on every other call.
A check that runs out of time says so: it used to count as a file that parses (2026-12-22).
~/core is the same: timers, hooks and `hive` run its files from disk the moment they are saved. A missing `+` in an uncommitted
watchdog.py edit stopped the watchdog twice on 2026-12-30 and its editor was told nothing, so top-level core/*.py and core/hive count too.
"""
import os, re, shlex, subprocess, time, warnings
from pathlib import Path

DASH = Path.home() / "modules/dash"
CORE = Path.home() / "core"
WINDOW = 120
LIMIT = 5   # seconds for node; the hook that calls this is itself stopped at 10
UNCHECKED = "could not be checked"


def _core(p):
    """A file in core's top folder that something runs from disk: its .py files but the tests, and hive itself."""
    try: p = Path(p).resolve()
    except (OSError, ValueError): return False
    return p.parent == CORE.resolve() and (p.name == "hive" or p.suffix == ".py" and not p.name.startswith("test_"))


def _served(p):
    try: p = Path(p).resolve()
    except (OSError, ValueError): return False
    try: rel = p.relative_to(DASH.resolve())
    except ValueError: return False
    if rel.parts[:1] == ("web",): return p.suffix in (".js", ".mjs") and "test" not in rel.parts and "node_modules" not in rel.parts
    return len(rel.parts) == 1 and p.suffix == ".py"


def _recent(cmd):
    """Dash and core files changed in the last WINDOW seconds whose name the Bash command mentions."""
    now, out = time.time(), []
    core = {n for n in re.findall(r"[\w-]+\.py\b", cmd)} | ({"hive"} if re.search(r"(?<![\w.-])hive(?![\w.-])", cmd) else set())
    for f in (CORE / n for n in sorted(core)):
        try:
            if now - f.stat().st_mtime < WINDOW and _core(f): out.append(f)
        except OSError: pass
    if "dash" not in cmd and ".js" not in cmd and ".py" not in cmd: return out
    roots = [(DASH / "web", ("*.js", "*.mjs")), (DASH, ("*.py",))]
    for root, pats in roots:
        for pat in pats:
            for f in (root.rglob(pat) if root.name == "web" else root.glob(pat)):
                try:
                    if now - f.stat().st_mtime < WINDOW and f.name in cmd and _served(f): out.append(f)
                except OSError: pass
    return out


def _err(f):
    if f.suffix == ".py" or _core(f):
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore"); compile(f.read_bytes(), str(f), "exec")
        except SyntaxError as e: return f"line {e.lineno or '?'}: {type(e).__name__}: {e.msg}"[:180]
        except ValueError as e: return f"line ?: {type(e).__name__}: {e}"[:180]   # a null byte, on older Pythons
        except OSError: pass
        return None
    try:
        with open(f, "rb") as fh:
            r = subprocess.run(["node", "--input-type=module", "--check"], stdin=fh, capture_output=True, text=True, timeout=LIMIT)
    except subprocess.TimeoutExpired: return f"{UNCHECKED}: node took over {LIMIT} s"
    except OSError: return None   # no node here
    if r.returncode == 0: return None
    lines = [l for l in (r.stderr or "").splitlines() if l.strip()]
    where = next((m.group(1) for l in lines if (m := re.search(r"(?:\[stdin\]|line )[: ]?(\d+)", l))), "?")
    what = next((l.strip() for l in lines if re.search(r"Error:", l)), lines[-1].strip() if lines else "does not parse")
    return f"line {where}: {what[:160]}"


def check(payload):
    tool, ti = payload.get("tool_name", ""), payload.get("tool_input") or {}
    if tool in ("Edit", "Write", "MultiEdit", "NotebookEdit"):
        fs = [Path(ti.get("file_path", ""))] if ti.get("file_path") and (_served(ti["file_path"]) or _core(ti["file_path"])) else []
    elif tool == "Bash": fs = _recent(str(ti.get("command", "")))
    else: return None
    bad = [(f, e) for f in fs if (e := _err(f))]
    slow = [f for f, e in bad if e.startswith(UNCHECKED)]; bad = [(f, e) for f, e in bad if f not in slow]
    late = ("Nobody knows yet whether this file, which the live web app serves straight from disk, still parses: the check ran out of time. "
            "Run it yourself now:\n" + "\n".join(f"node --input-type=module --check < {shlex.quote(str(f))}" for f in slow)) if slow else None
    row = lambda f, e: f"- {f.relative_to(Path.home()) if f.is_relative_to(Path.home()) else f} {e}"
    core = "\n".join(row(f, e) for f, e in bad if _core(f)); dash = "\n".join(row(f, e) for f, e in bad if not _core(f))
    out = [late] if late else []
    if dash: out.append("The live web app serves this file straight from disk and it no longer parses, so the person's page can be blank "
                        f"right now:\n{dash}\nFix it before anything else (or put the last good copy back), then carry on.")
    if core: out.append("Timers, hooks and `hive` run this core file straight from disk, committed or not, and it no longer parses, so whatever "
                        f"runs it fails right now:\n{core}\nIf the edit is yours, fix it before anything else. If it isn't, its editor may be "
                        "halfway through: look again in a minute, and if it is still broken fix only that line and tell them.")
    return "\n\n".join(out) or None
