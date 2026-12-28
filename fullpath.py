"""File names in an agent's post, written so that they open.

The app links a name in a post only when it starts at home (`projects/x/docs/plan.md`). Agents often leave out the front (`docs/plan.md`), and then there is
nothing to press: a quarter of the names in the person's chats on 25 and 26 December 2026. So `hive post` writes the whole path into the post itself:

  1. The author's own last calls say which file is meant: the ones that name it, or that ran in a folder which has it. When the newest of them used a copy
     outside the shared folders ($TMPDIR), the name stays as it is, because the app can't open that copy and the live file of that name is another one.
  2. No call names it: the one file that fits, in a folder this post or its thread names or at the top of a project or module.

For a document with no folder, require one explicit path in the recent calls. Never infer it from the thread or working folder.

Where several files fit (each board of a project has a parts/parts.json), only the one in a folder this same post names counts. A name that still fits two
files, or none, stays as written. So does all in a code block, and a name that shares its backticks with other words, such as a command.
"""
import functools
import glob
import json
import os
import re
from pathlib import Path

HOME = Path.home()
ROOTS = ("projects", "kb", "modules", "core", "tools", "investigations")   # what the app links: KBREF and KBEXT in modules/dash/web/js/ui/markdown.js
EXT = r"(?:md|markdown|txt|csv|json|ya?ml|py|sh|html|tsv|v|sv|vh|spice|sp|cir|tcl|sdc|toml|mk|lef|def|rst|log|c|h|cc|cpp|hpp|js|css|tex|bib|mag|cfg|ini|xml|ext|dat|inc|il|ys|smtc|smt2|ywa?|out|d|sby|sdf|spef|f|vvp|tech|drc|lvs|lib|lyrdb|rpt|gtkw|nodes|sim|info|mcy|lock|exit|pdf|png|jpe?g|gif|webp|svg|kicad_pcb|kicad_sch|(?:gds|oas)(?:\.gz)?|diff|patch|jsonl)"
SHORT = re.compile(r"(?<!`)`((?:[\w@+-][\w.@+-]*/)+[\w.@+-]+\." + EXT + r")`(?!`)")
DOCUMENT = re.compile(r"(?<!`)`([\w@+-][\w.@+-]*\.(?:md|markdown|pdf|csv|txt|html))`(?!`)")
WHOLE = re.compile(r"(?<![\w/.@+-])(?:~/|/home/[\w.-]+/)?((?:" + "|".join(ROOTS) + r")/[\w.@+-]+(?:/[\w.@+-]+)*)")
FENCE = re.compile(r"^[ \t]*(`{3,}|~{3,})[^\n]*\n.*?(?:^[ \t]*\1[^\n]*$|\Z)", re.M | re.S)
CD = re.compile(r"(?:^|[;&|(\n])[ \t]*cd[ \t]+(?:--[ \t]+)?[\"']?((?:~|\$HOME|/|[\w.@+-])[\w./@+-]*)")
TAIL, LAST = 4 * 2**20, 200   # of the session's log, which can be 2 GB: its last 4 MB, and the last 200 calls in them


def calls(home=HOME):
    """The author's last calls, newest first: (the folder it ran in, its input as text). Nothing when there is no log to read (a boxed agent, a script)."""
    sid, base, out = os.environ.get("CLAUDE_CODE_SESSION_ID", ""), os.environ.get("CLAUDE_CONFIG_DIR") or home / ".claude", []
    if not re.fullmatch(r"[\w-]{8,}", sid): return out
    for f in list(Path(base, "projects").glob(f"*/{sid}.jsonl"))[:1]:
        with open(f, "rb") as h:
            cut = max(0, h.seek(0, 2) - TAIL); h.seek(cut); lines = h.read().split(b"\n")[1 if cut else 0:]
        for line in reversed(lines):
            if b'"tool_use"' not in line: continue
            try: r = json.loads(line)
            except ValueError: continue
            said = r.get("message") if isinstance(r, dict) and r.get("type") == "assistant" else None
            for c in reversed(said["content"] if isinstance(said, dict) and isinstance(said.get("content"), list) else []):
                if isinstance(c, dict) and c.get("type") == "tool_use" and isinstance(c.get("input"), dict):
                    out.append((str(r.get("cwd") or home), "\n".join(v for v in c["input"].values() if isinstance(v, str))))
            if len(out) >= LAST: break
    return out


def thread(board, th):
    """What a thread's posts said, as one text."""
    out = []
    with open(board, errors="replace") as f:
        for line in f:
            if th not in line: continue
            try: q = json.loads(line)
            except ValueError: continue
            if isinstance(q, dict) and th in (q.get("thread"), q.get("id")): out.append(str(q.get("text") or ""))
    return "\n".join(out[-300:])


def _dir(d, cwd, home):
    """A folder as a shell line writes it, from the root. None when it holds a variable."""
    d = re.sub(r"^(?:~|\$HOME)(?=/|$)", str(home), d)
    return None if "$" in d or "~" in d else os.path.normpath(os.path.join(cwd or str(home), d))


@functools.lru_cache(LAST)
def _ran(cwd, text, home):
    """The folders a call worked in: each one it went to, then the one it started in."""
    return [d for d in (*(_dir(m.group(1), cwd, home) for m in CD.finditer(text)), cwd) if d]


def _written(short, text):
    """The folder in front of this name, each time the text has one there. By hand and not by a pattern, which took minutes on a call that holds a long base64 string."""
    at = text.find(short)
    while at >= 0:
        end, n = at + len(short), at
        if not re.match(r"[\w/-]|\.\w", text[end:end + 2]):
            while n and at - n < 1000 and (text[n - 1].isalnum() or text[n - 1] in "~$_./@+-"): n -= 1
            if text[n:at].endswith("/"): yield text[n:at]
        at = text.find(short, end)


def used(short, log, home=HOME, explicit=False):
    """The files the author's last calls used by this name, newest first, as real paths."""
    out = []
    for cwd, text in log:
        hit = [f for w in _written(short, text) if (d := _dir(w, cwd, home)) and os.path.isfile(f := os.path.join(d, short))] \
            or [f for d in (() if explicit else _ran(cwd, text, home)) if os.path.isfile(f := os.path.join(d, short))]
        out += [r for r in dict.fromkeys(map(os.path.realpath, hit)) if r not in out]
    return out


def folders(text):
    """Every folder the text names from home, and each one above it down to projects/x."""
    out = set()
    for m in WHOLE.finditer(text):
        parts = m.group(1).rstrip(".").split("/", 16)[:16]
        out.update("/".join(parts[:n]) for n in range(len(parts), 1, -1))
        if parts[0] in ("core", "kb"): out.add(parts[0])
    return out


def tops(home=HOME):
    """The shared folders, and each project and module."""
    out = list(ROOTS)
    for r in ("projects", "modules"):
        try: out += [f"{r}/{e.name}" for e in os.scandir(home / r) if e.is_dir(follow_symlinks=False) and not e.name.startswith((".", "_"))]
        except OSError: pass
    return out


def whole(text, log=(), before="", home=HOME, *, documents=True):
    """(the text with whole paths, {short: whole}). log: calls(). before: what the thread said so far. Either may be a function: it is called only when a name needs it."""
    home, found = Path(home), {}
    if "`" not in text: return text, found
    base, here, near = str(home.resolve()) + "/", folders(text), None
    shut = [m.span() for m in FENCE.finditer(text)]
    patterns = (SHORT, DOCUMENT) if documents else (SHORT,)
    names = [m for pattern in patterns for m in pattern.finditer(text) if not any(a <= m.start() < b for a, b in shut) and not os.path.lexists(home / m.group(1))]
    names.sort(key=lambda m: m.start())
    if not names: return text, found
    if callable(log): log = log()
    mine = lambda f: f.startswith(base) and f[len(base):].split("/")[0] in ROOTS
    for s in dict.fromkeys(m.group(1) for m in names):
        if "/" not in s:
            fit = used(s, log, home, explicit=True)
            if len(fit) == 1 and mine(fit[0]): found[s] = fit[0][len(base):]
            continue
        fit = used(s, log, home)
        if fit and not mine(fit[0]): continue
        if not fit:
            if near is None: near = here | folders(before() if callable(before) else before) | set(tops(home))
            fit = list({os.path.realpath(home / d / s) for d in near if os.path.isfile(home / d / s)})
            own = fit[0][len(base):-len(s) - 1] if len(fit) == 1 else ""
            if own.count("/") > 1:   # projects/x/boards/one: the other boards count too, named or not
                fit += [r for g in glob.glob(f"{glob.escape(str(home / own.rsplit('/', 1)[0]))}/*/{glob.escape(s)}") if (r := os.path.realpath(g)) not in fit]
        fit = list(filter(mine, fit))
        if len(fit) > 1:
            said = {os.path.realpath(home / d / s) for d in here}; fit = [f for f in fit if f in said]
        if len(fit) == 1: found[s] = fit[0][len(base):]
    out, at = [], 0
    for m in names:
        if m.group(1) in found: out += [text[at:m.start(1)], found[m.group(1)]]; at = m.end(1)
    return "".join(out) + text[at:], found
