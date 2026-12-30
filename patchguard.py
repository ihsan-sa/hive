#!/usr/bin/env python3
"""Stop, once, a `patch` or `git apply` that would change a guarded part of the live core: bin/cc-prewait-hook asks before() ahead of each Bash call.
On 2026-12-29 an agent took an edit of the starter's usage check in and out of the live file, once with a script and once with `patch`. The kb note
never-run-starter-py-by-hand stops the script; it can't see inside a patch file. This reads the patch, tries it on a copy of the guarded file in a temp
folder, and compares the guarded part before and after (steer/safety.py region(): the reviewer's brief, the Red list, the starter's usage check, the
usage_stop_pct lines). Nothing in the command is run, apart from a `git diff` or `git show` that feeds the patch. A patch to a copy elsewhere, a dry run, or one that leaves the guarded part alone goes through, and
so does one that can't be read or found, unless the command itself names a guarded file as its target: then it asks. Once a run for each change, then it is let through."""
import fnmatch, hashlib, json, os, re, subprocess, sys, tempfile, time
from pathlib import Path
CORE = Path(__file__).resolve().parent
QUICK = re.compile(r"\bpatch\b|\bapply\b")
IS_PATCH = re.compile(r"(?:\S*/)?patch(?=\s|$)")
IS_APPLY = re.compile(r"(?:\S*/)?git\s+((?:(?:-[Cc]\s*\S+|--[\w-]+(?:=\S+)?)\s+)*)apply(?=\s|$)")
PATCH_VALUED = ("-p", "-i", "-d", "-o", "-F", "-r", "-B", "-z", "-D", "-g", "-V", "-x", "-Y", "--strip", "--input", "--directory", "--output", "--fuzz", "--reject-file")
APPLY_VALUED = ("-p", "-C", "--include", "--exclude", "--directory", "--whitespace", "--build-fake-ancestor")
DRY = ("--dry-run", "--check", "--stat", "--numstat", "--summary", "--help", "--version")
BIG = 3_000_000


def safety():
    if str(CORE / "steer") not in sys.path: sys.path.insert(0, str(CORE / "steer"))
    import safety as s
    return s


def files(text):
    """[(old name, new name, section)] of a patch: each `--- a` / `+++ b` pair with its hunks. A pair inside a hunk (a patch of a patch) is text."""
    lines, out, i = text.splitlines(keepends=True), [], 0
    name = lambda l: l[4:].rstrip("\r\n").split("\t")[0].strip().strip('"')
    while i < len(lines) - 1:
        if not (lines[i].startswith("--- ") and lines[i + 1].startswith("+++ ")): i += 1; continue
        a, b, start = name(lines[i]), name(lines[i + 1]), i
        i += 2
        while i < len(lines) and (m := re.match(r"@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@", lines[i])):
            old, new = (int(x) if x is not None else 1 for x in m.groups())
            i += 1
            while i < len(lines) and (old > 0 or new > 0 or lines[i].startswith("\\")):
                c = lines[i][:1]
                if c in " \r\n": old -= 1; new -= 1
                elif c == "-": old -= 1
                elif c == "+": new -= 1
                elif c != "\\": break
                i += 1
        out.append((a, b, "".join(lines[start:i])))
    return out


def strip(name, n):
    """The path after -pN; None for no -p at all is the bare name, as patch does it."""
    if name == "/dev/null": return ""
    if n is None: return os.path.basename(name)
    parts = re.split(r"/+", name)
    return "/".join(parts[n:]) if len(parts) > n else ""


def held(p): return Path(p).read_text(errors="replace")


def tried(text, section, back, whole):
    """The file as it would be after the patch, tried on a copy; None when it wouldn't change. `whole`: git apply writes nothing if a hunk fails."""
    with tempfile.TemporaryDirectory(prefix="patchguard-") as d:
        new, cut = Path(d, "new"), Path(d, "cut")
        new.write_text(text); cut.write_text(section)
        got = subprocess.run(["patch", "-s", "-f", "--no-backup-if-mismatch", "-r", "-", *(["-R"] if back else []), "-i", str(cut), str(new)],
                             cwd=d, capture_output=True, timeout=10, env={"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "TMPDIR": d})
        return None if got.returncode and whole or not new.exists() else new.read_text(errors="replace")


def wants(name, pats):
    """Does git apply take this path: the first --include or --exclude that matches decides."""
    for k, v in pats:
        if fnmatch.fnmatchcase(name, v): return k == "include"
    return not any(k == "include" for k, _ in pats)


def shown(S, b, where, put):
    """The text a `git diff` or `git show` in this command prints, by asking git for it read-only; None when its words can't all be known, or it is still empty."""
    words = S.shell_tokens(S.unredirected(b))
    at = next((i for i, w in enumerate(words) if w in ("diff", "show")), 0)
    if words[:1] != ["git"] or where is None or any(w not in ("-C",) and words[i] != "-C" for i, w in enumerate(words[1:at])): return None
    known = [x for w in words for x in ((put(w) or "$").split() if "$" in w else [w])]
    if any(re.search(r"[$`]", w) or re.match(r"-(?:o|-output|-ext-diff|-textconv|O)", w) for w in known): return None
    at = known.index(words[at])
    try:
        got = subprocess.run([*known[:at + 1], "--no-ext-diff", "--no-textconv", "--no-color", *known[at + 1:]], cwd=where, capture_output=True, timeout=5, env={**os.environ, "GIT_OPTIONAL_LOCKS": "0"})
        return got.stdout.decode(errors="replace") or None if len(got.stdout) < BIG else None
    except (OSError, subprocess.SubprocessError): return None


def calls(S, command, cwd):
    """Each patch or git apply this command runs: {git, dir, opts, args, text, said}. `text` is the patch, None when it can't be known from here."""
    heads = {}                                                     # the opening line of each heredoc -> its body
    def keep(m):
        tag = f"H{len(heads)}x"
        heads[tag] = m.group(0).split("\n", 1)[1].rsplit("\n", 1)[0] + "\n"
        return f"<<{tag}{m.group(3)}"
    plain = S.HEREDOC.sub(keep, command)
    env = {"HOME": str(Path.home()), "TMPDIR": os.environ.get("TMPDIR", "/tmp"), "PWD": cwd}
    shells, before, fed, fed_at, wrote = [], "", "", None, {}
    def put(v):
        v = S.at_home(S.resolve(v, {**env, "PWD": cwd or "$PWD"}))
        return None if re.search(r"[$`*?]", v) else v
    def full(v, base): v = put(v); return None if v is None or (base is None and not v.startswith("/")) else os.path.normpath(os.path.join(base or "/", v))
    def read(p):
        if p in wrote: return wrote[p]
        try: return None if p is None or os.path.getsize(p) > BIG or not os.path.isfile(p) else Path(p).read_text(errors="replace")
        except OSError: return None
    for seg, op in S.segments(plain):
        b, prev, before = S.body(seg), before, op
        if (m := S.ASSIGNS.fullmatch(seg.strip())): env[m.group(1)] = S.resolve(m.group(2), env); continue
        if not b or b.startswith("#"): before = op if seg.strip() or op != "\n" else prev; continue
        u = S.QUOTED.sub("''", seg)
        shells += [cwd] * u.count("(")
        here, piped = cwd, prev in ("|", "|&")
        if not piped and op not in ("|", "&"):
            moved = S.follow_cd(b, cwd or "", env)
            if moved and (prev != "||" or moved[0]): cwd = full(moved[0], cwd) if moved[0] else None
        for _ in range(u.count(")")):
            if shells: cwd = shells.pop()
        inner = S.INNER.match(b)
        if inner: yield from calls(S, inner.group(2), here); continue
        doc = re.search(r"<<(H\d+x)\b", b)
        out = re.search(r"(?<![\d&>])>\s*([^\s>&|;]+)", S.QUOTED.sub(lambda q: q.group(0).strip("\"'"), b))
        if out and (p := full(out.group(1), here)): wrote[p] = heads[doc.group(1)] if doc and re.match(r"cat\b", b) else shown(S, b, here, put) if b.startswith("git") else None
        git = IS_APPLY.match(b)
        if not git and not IS_PATCH.match(b): fed, fed_at = (b, here) if op in ("|", "|&") else ("", None); continue
        words = S.shell_tokens(S.unredirected(b[git.end():] if git else b.split(None, 1)[1] if " " in b else ""))
        opts, args = S.options(words, APPLY_VALUED if git else PATCH_VALUED)
        where = here
        for k, v in re.findall(r"(-C)\s*(\S+)", git.group(1)) if git else [(k, v) for k, v in opts if k in ("-d", "--directory")]: where = full(v.strip("\"'"), where)
        src = [v for k, v in opts if k in ("-i", "--input")] if not git else [a for a in args if a != "-"]
        if not git and len(args) > 1: src = src or args[1:2]
        came = re.search(r"(?<![<\d])<\s*(\"[^\"]*\"|'[^']*'|[^\s<>()]+)", b)
        if src: text = [read(full(s, here if git and not git.group(1) else where)) for s in src]   # patch -d and git -C move before they open the file
        elif doc: text = [heads[doc.group(1)]]
        elif came: text = [read(full(came.group(1).strip("\"'"), here))]
        elif piped and (m := re.match(r"cat\s+([^\s<>|;&]+)\s*$", fed)): text = [read(full(m.group(1).strip("\"'"), here))]
        else: text = [shown(S, fed, fed_at, put) if piped and fed.startswith("git") else None]
        yield {"git": bool(git), "dir": where, "opts": opts, "args": [put(a) or a for a in args], "text": None if None in text else "\n".join(text), "said": S.resolve(f"{fed} {b}", env)}
        fed = ""


def guarded(command, cwd, core=CORE):
    """[(file, digest of the change or "unread")] for the guarded parts of the live core this command would patch."""
    S, out, core = safety(), [], str(core)
    for c in calls(S, command, cwd):
        opts, where = dict(c["opts"]), c["dir"]
        if where is None or any(k in DRY for k in opts) and "--apply" not in opts: continue
        if not c["git"] and ("-o" in opts or "--output" in opts): continue
        n = next((v for k, v in c["opts"] if k in ("-p", "--strip")), "1" if c["git"] else None)
        n = int(n) if n and n.isdigit() else None
        back = "-R" in opts or "--reverse" in opts
        pats = [(k[2:], v) for k, v in c["opts"] if k in ("--include", "--exclude")]
        base = os.path.join(where, opts.get("--directory", "")) if c["git"] else where
        one = os.path.normpath(os.path.join(where, c["args"][0])) if not c["git"] and c["args"] else ""
        live = {os.path.join(core, g): g for g in S.GUARDED}
        if c["text"] is None:
            # The patch isn't there to read. Ask only when the command's own words put it on a guarded file: `patch starter.py`, or a git diff of it piped back in.
            named = [one] if one else [os.path.normpath(os.path.join(base, w)) for w in re.findall(r"[\w./~-]+", c["said"].partition(" -- ")[2] or " ".join(v for _, v in pats))]
            out += [(live[p], "unread") for p in dict.fromkeys(named) if p in live]
            continue
        now = {}
        for a, b, section in files(c["text"]):
            names = [one] if one else [os.path.normpath(os.path.join(base, s)) for x in (b, a) if (s := strip(x, n))]
            p = next((x for x in names if x in live), None)
            if not p or c["git"] and pats and not wants(os.path.relpath(p, where), pats): continue
            now.setdefault(p, []).append(section)
        for p, sections in now.items():
            if not os.path.isfile(p): continue
            text = held(p)
            new = tried(text, "".join(sections), back, c["git"] and "--reject" not in opts)
            if new is None: continue
            was, then = S.region(live[p], text), S.region(live[p], new)
            if was != then: out.append((live[p], hashlib.sha256(f"{was}\0{then}".encode()).hexdigest()[:12]))
    return out


def before(name, run, payload, core=CORE, state=None):
    """For the hook before a Bash call: the text to refuse it with, once a run for each change. "" lets it run."""
    try:
        command = (payload.get("tool_input") or {}).get("command") or ""
        if payload.get("tool_name") != "Bash" or not name or not QUICK.search(command) or len(command) > 200_000: return ""
        new, seen = [], Path(state or Path.home() / ".hive") / "patchguard-seen"
        for g, what in guarded(command, payload.get("cwd") or "", core):
            seen.mkdir(parents=True, exist_ok=True)
            try: os.close(os.open(seen / re.sub(r"[^\w.-]", "", f"{name}-{run}-{g}-{what}"), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o644))
            except FileExistsError: continue
            new.append((g, what))
        if not new: return ""
        with (seen.parent / "patchguard.jsonl").open("a") as f:
            f.write("".join(json.dumps({"at": time.time(), "name": name, "run": str(run), "file": g, "change": w}) + "\n" for g, w in new))
        sure = [g for g, w in new if w != "unread"]
        return (f"Not run yet, for one second look. This patch {'changes' if sure else 'may change (it could not be read from here)'} the guarded part of the live core file "
                f"{', '.join(dict.fromkeys(g for g, _ in new))}: the starter's usage check, the Red list, the reviewer's brief or the usage stop. "
                "That part changes only after the reviewer approves and the person's word states the change, and a live edit counts as a crossed limit even if you undo it. "
                "To try it, patch a copy in $TMPDIR and post the diff. If it is approved, or puts the approved text back, send the call again as it is: it asks once.")
    except Exception: return ""
