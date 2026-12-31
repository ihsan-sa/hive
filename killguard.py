#!/usr/bin/env python3
"""Refuse a Bash call that would kill systemd: bin/cc-prewait-hook asks refuse() before every call.
Twice (2026-11-05, 2026-12-24) an agent put the pid of the user manager (`systemd --user`) in a `kill`, and every service and heavy job stopped.
The kb note only asks once and only after a `ps ... ppid`; the second time the pid was looked at and killed in the same command.
A pid written out is looked up. For a variable, `$(...)`, `xargs kill` and `pkill` nothing is run: the text of the command says where the pid comes from,
and three sources can give the manager: the parent of a process (an orphan's parent is the manager), a list of processes that nothing narrows down, and a
pattern its command line matches. All else runs. A kill inside a script file isn't seen. Read against a week of agents' real kills: test_killguard.py has the shapes."""
import os, re, shlex
from pathlib import Path

MANAGER = "/usr/lib/systemd/systemd --user"
HEREDOC = re.compile(r"(<<-?[ \t]*(['\"]?)([A-Za-z_][\w.-]*)\2[^\n]*\n)(.*?)(\n[ \t]*\3[ \t]*(?=\n|$)|\Z)", re.S)
START = (r"(?:^|[;&|({\n`!]|\b(?:then|do|else|command|builtin|exec|env|sudo|nice|nohup|setsid)[ \t]|\btimeout[ \t]+(?:-\S+[ \t]+)*[\d.]+[smh]?[ \t]|[ \t]-l?c[ \t]+['\"])"
         r"[ \t]*(?:/usr)?(?:/bin/)?")
KILL = re.compile(START + r"kill[ \t]+([^;&|\n)`]*)")
CALL = re.compile(START + r"(kill|pkill|killall)[ \t]+")
XARGS = re.compile(r"\|[ \t]*xargs\b[^|;&\n]*?[ \t](?:/usr)?(?:/bin/)?kill\b(?![ \t]+-(?:0|l)\b)")
VAR = re.compile(r"\$\{?[#!]?([A-Za-z_]\w*)")
CHECKED = re.compile(r"!=\s*[\"']?systemd\b|\bsystemd[\"']?\)\s*(?:continue|;;)|grep -\w*v\w* [\"']?systemd\b"
                     r"|\bps -o (?:args|cmd|comm)= -p [\"']?\$\w+[\"']? *\| *grep -\w*q")   # the command looks at the name itself before it kills


RUNS = re.compile(r"(?:\b(?:python3?|bash|sh)[ \t]+(?:-\w+[ \t]+)*|\bheavy[ \t][^;|&\n]*?|^|[;&|(\n][ \t]*)(?P<file>[^\s;&|()<>=]*(?:test_agent_login\.py|test_core\.sh)[\"']?)"
                  r"|\bfor[ \t]+\w+[ \t]+in\b[^;\n]*?[ \t](?P<loop>[^\s;&|()]*test_(?:\*|agent_login)[^\s;&|()]*)[^\n]*[;\n][^#]*?\b(?:python3?)[ \t]")


def comm(pid):
    try: return Path(f"/proc/{pid}/comm").read_text().strip()
    except OSError: return ""


def quoted(text, i):
    """Is place i inside quotes that no shell is given to run (`bash -c '...'` is)?"""
    k, quote, at = 0, "", 0
    while k < i:
        c = text[k]
        if c == "\\" and quote != "'": k += 1
        elif quote: quote = "" if c == quote else quote
        elif c in "'\"": quote, at = c, k
        elif c == "#" and (k == 0 or text[k - 1] in " \t\n;"): k = (text.find("\n", k) + 1 or len(text)) - 1   # a comment: an apostrophe in it opens nothing
        k += 1
    return bool(quote) and not re.search(r"(?:\s-\w*c|\beval)\s*$", text[:at])


def targets(command):
    """The pids each written-out `kill` in this command names; -1 is every process. `kill -0` and `kill -l` stop nothing."""
    out = []
    command = HEREDOC.sub(r"\1", command)
    for m in KILL.finditer(command):
        if quoted(command, m.start(1)): continue
        args = re.sub(r"[ \t]#.*|\d*>.*", "", m.group(1)).split()
        if not args or args[0] in ("-0", "-l", "-L"): continue
        if args[0] in ("-s", "-n"):
            if args[1:2] == ["0"]: continue
            args = args[2:]
        elif args[0] != "--" and args[0].startswith("-"): args = args[1:]
        out += [int(a) for a in (x.strip("'\"") for x in args) if re.fullmatch(r"-?\d+", a)]
    return out


def walk(text, i, stop):
    """Where the piece that starts at i ends: at the first character in `stop`, or a `)` it didn't open, outside quotes and `$(...)`."""
    quote, depth = "", 0
    while i < len(text):
        c = text[i]
        if c == "\\" and quote != "'": i += 2; continue
        if quote: quote = "" if c == quote else quote
        elif c in "'\"": quote = c
        elif c == "(": depth += 1
        elif c == ")":
            if not depth: return i
            depth -= 1
        elif not depth and c in stop: return i
        i += 1
    return len(text)


def pipeline(text, end):
    """The pipeline that feeds what stands at `end`."""
    i = 0
    while (j := walk(text, i, ";&\n")) < end: i = j + 1
    piece = text[i:end]
    while (m := re.match(r"[^'\"|]*?(?:\$?\(|\b(?:do|then|else)\s)", piece)) and walk(piece, m.end(), "") == len(piece): piece = piece[m.end():]
    k = max((m.end() for m in re.finditer(r"\|\|", piece)), default=0)
    return piece[k:]


def sources(name, command):
    """Every text in this command that the variable `name` gets its value from."""
    for m in re.finditer(rf"(?:^|[\s;&|(]){name}\+?=", command): yield command[m.end():walk(command, m.end(), " \t;&|\n")]
    for m in re.finditer(rf"\bfor[ \t]+{name}[ \t]+in\b", command): yield command[m.end():walk(command, m.end(), ";\n")]
    for m in re.finditer(rf"\b(?:read|mapfile|readarray)\b((?:[ \t]+[-\w]+)*?)[ \t]+{name}\b", command):
        after = command[m.end():walk(command, m.end(), ";|&\n")]
        fed = after if "<(" in after or "<<<" in after else ""
        if not fed:   # `... | while read a b; do` and `while read a b; do ...; done < <(...)`
            before = pipeline(command, m.start()); fed = before if "|" in before else command[(d := command.find("done", m.end())):walk(command, d, ";|&\n")] if "done" in command[m.end():] else ""
        n = len([w for w in m.group(1).split() if not w.startswith("-")]) + 1
        yield f"{fed} | awk '{{print ${n}}}'"


def words(text):
    try: return shlex.split(text, comments=True)
    except ValueError: return text.split()


def fill(text, command, seen=()):
    """`text` with each variable replaced by what this command or session sets it to. What can't be told is left out: empty is the worst it can be."""
    def one(m):
        name = m.group(1); got = "" if name in seen else next(sources(name, command), None)
        if got is None: return os.environ.get(name, "")
        return "/mktemp/" if "mktemp" in got else fill(got.strip("'\""), command, (*seen, name))
    return re.sub(r"\$\{?([A-Za-z_]\w*)(?:[^\w}][^}]*)?\}?" if "${" in text else r"\$([A-Za-z_]\w*)", one, re.sub(r"\$\(.*\)|`.*`", "", text))


def hits(pattern, line):
    try: return bool(re.search(pattern, line))
    except re.error: return False


def by_pattern(tool, args, command, seen, line=None):
    """Can this pkill, pgrep, killall or pidof pick the manager? With `line` (a full command line, a name): can it pick that process?"""
    a, flags, pattern, narrowed, i = args, "", [], False, 0
    while i < len(a):
        w = a[i]; i += 1
        if w == "--": pattern += a[i:]; break
        if re.match(r"\d*[<>]", w): i += w[-1] in "<>"; continue
        if w in ("-0", "--signal=0"): return False
        if w == "--parent" or re.match(r"-[a-zA-Z]*P", w) and tool in ("pkill", "pgrep"):
            of = w.split("P", 1)[1] if w[1:2] != "-" and w.split("P", 1)[1] else (a[i:i + 1] or [""])[0]; i += of not in w
            if of in ("1", "0") or any(comm(p) == "systemd" for p in re.findall(r"\b\d+\b", of)) or can_be(of, command, seen): return True
            narrowed = True
        elif re.fullmatch(r"-[a-zA-Z]*[uUgGstFdr]|--(euid|uid|pgroup|group|session|terminal|pidfile|signal|delimiter|runstates|user)", w):
            i += 1; narrowed |= bool(re.fullmatch(r"-[a-zA-Z]*[gstF]|--(pgroup|session|terminal|pidfile)", w)) and tool in ("pkill", "pgrep"); flags += w
        elif w.startswith("-") and w != "-": flags += w if len(w) > 1 and not w[1:].isupper() else ""
        else: pattern.append(w)
    if narrowed: return False
    if tool in ("killall", "pidof"): return (line[1] if line else "systemd") in pattern or tool == "killall" and not pattern and "u" in flags
    if not pattern: return bool(flags)
    line = (line or (MANAGER, "systemd"))[not re.search(r"-[a-zA-Z]*f|--full", flags)]
    p = fill(pattern[0], command)
    if re.search(r"(?<!-)-[a-zA-Z]*v|--inverse", flags): return not hits(p, line)
    return hits(f"^(?:{p})$" if re.search(r"-[a-zA-Z]*x|--exact", flags) else p, line)


def by_list(text, command):
    """`ps` with nothing after it that leaves the manager's line out, or a column that holds the parent."""
    columns = [c.split("=")[0].split(":")[0] for o in re.findall(r"\bps\b[^|;)]*?[ \t]-?\w*o[ \t]*([\w=:,%]+)", text) for c in o.split(",") if c]
    shown = re.findall(r"print(?:f[^,}]*,)?[ \t]*\$(\d+)", text)
    if "ppid" in columns and (columns[int(shown[-1]) - 1:int(shown[-1])] == ["ppid"] if shown else "awk" not in text): return True
    if re.search(r"\bps\b[^|]*[ \t](?:--?(?:p|pid|C|q|ppid|s|g|t)\b|[\"']?\$|\d)", text) or "|" not in text and not columns: return False
    rest = text.split("|", 1)[1] if "|" in text else ""
    line = f"{os.environ.get('USER') or Path.home().name} {MANAGER}"
    for m in re.finditer(r"\bgrep\b((?:[ \t]+-[\w-]+)*)[ \t]+('[^']*'|\"[^\"]*\"|[^\s|)]+)", rest):
        if not re.search(r"-\w*v", m.group(1)) and not hits(fill(m.group(2).strip("'\""), command), line): return False
    return not re.search(r"\bawk\b.*(?:/[^/]+/|==|~|index\(|END)", rest) and not re.search(r"\bsed\b.*/", rest)


PARENT = re.compile(r"\bPPid\b|/stat\b[^|)]*\|.*(?:\$4|-f ?4)|\$4.*/proc/[^ ]*/stat\b|user@\d+\.service|init\.scope")


def can_be(text, command, seen=(), line=None):
    """Can the pids `text` stands for hold the user manager's? With `line` (a full command line, a name): can a pgrep or pidof in it pick that process?"""
    if not line and PARENT.search(text): return True
    for m in re.finditer(r"\b(pgrep|pidof)[ \t]+", text):
        if by_pattern(m.group(1), words(text[m.end():walk(text, m.end(), ";|&\n`")]), command, seen, line):
            rest = text[walk(text, m.end(), ";|&\n"):]
            if not re.search(r"\bgrep\b|\bawk\b.*/[^/]+/", rest): return True
    if not line and re.search(r"\bps[ \t]", text) and by_list(text, command): return True
    return any(can_be(s, command, (*seen, v), line) for v in VAR.findall(text) if v not in seen for s in sources(v, command))


def unsure(command):
    """The part of this command that may kill the manager without its pid being written out, or ""."""
    command = HEREDOC.sub(r"\1", command)
    if CHECKED.search(command): return ""
    for m in CALL.finditer(command):
        if quoted(command, m.start(1)): continue
        args = command[m.end():walk(command, m.end(), ";|&\n")]
        if m.group(1) == "kill":
            if not re.match(r"-(0|l|L|s 0|n 0)\b", args) and can_be(args, command): return "kill " + args.strip()
        elif by_pattern(m.group(1), words(args), command, ()): return f"{m.group(1)} {args.strip()}"
    for m in XARGS.finditer(command):
        if quoted(command, m.start()): continue
        if can_be(pipeline(command, m.start()), command): return pipeline(command, m.end()).strip()
    return ""


def agents():
    """(pid, command line) of each running agent of this account. A release agent's command line holds its whole start page, so a loose `pkill -f` matches it."""
    out = []
    for d in Path("/proc").glob("[0-9]*"):
        try:
            if d.stat().st_uid == os.getuid() and (d / "comm").read_text().strip() == "claude": out.append((int(d.name), (d / "cmdline").read_bytes().replace(b"\0", b" ").decode("utf-8", "replace")))
        except OSError: pass
    return out


def hits_agents(command, agents=agents):
    """(the pkill or killall, the pids of running agents it would also end, the words it matched), or None. 2026-12-30: `pkill -f '[r]n.sh'` matched
    "turn shows" in the start page two agents carried in their command lines, and both ended mid-turn. A kill fed by pgrep or pidof (`$(...)`, a variable, xargs) is read the same way; a `ps | grep` list is not."""
    command, live = HEREDOC.sub(r"\1", command), None
    for m in CALL.finditer(command):
        if quoted(command, m.start(1)): continue
        args = command[m.end():walk(command, m.end(), ";|&\n")]; live = agents() if live is None else live
        if m.group(1) == "kill":
            got = [] if re.match(r"-(0|l|L|s 0|n 0)\b", args) else [pid for pid, line in live if can_be(args, command, (), (line, "claude"))]
            if got: return "kill " + args.strip(), got, ""
            continue
        got = [(pid, line) for pid, line in live if by_pattern(m.group(1), words(args), command, (), (line, "claude"))]
        if got:
            at = next((x for w in words(args) if not w.startswith("-") for x in [re.search(f".{{0,20}}(?:{fill(w, command)}).{{0,20}}", got[0][1])] if hits(fill(w, command), got[0][1]) and x), None)
            return f"{m.group(1)} {args.strip()}", [pid for pid, _ in got], at.group(0).strip() if at else ""
    for m in XARGS.finditer(command):
        if quoted(command, m.start()): continue
        live = agents() if live is None else live; fed = pipeline(command, m.start())
        got = [pid for pid, line in live if can_be(fed, command, (), (line, "claude"))]
        if got: return pipeline(command, m.end()).strip(), got, ""
    return None


def old_copy(command, cwd):
    """The folder of core this command tests, if its sandbox_inner.py still ends every process of the account when a test starts it with no sandbox round it
    (three times on 2026-12-26, before 7eac84d8), or None. test_agent_login.py is the test that did; test_core.sh and a loop over test_*.py run it too."""
    command = HEREDOC.sub(r"\1", command)
    for m in RUNS.finditer(command):
        which = "file" if m.group("file") else "loop"
        if quoted(command, m.start(which)): continue
        base = Path(cwd or ".")
        for c in re.finditer(r"(?:^|[;&|(\n])[ \t]*(?:cd|pushd)[ \t]+([^\s;&|)]+)", command[:m.start(which)]): base /= Path(fill(c.group(1).strip("'\""), command)).expanduser()
        path = lambda w: base / Path(fill(re.sub(r"\$\{?PWD\b\}?", ".", w).strip("'\""), command)).expanduser()
        core = path(m.group(which)).parent
        if m.group(which).strip("'\"").endswith("test_core.sh"):
            args = command[m.end():walk(command, m.end(), ";|&\n<>")].split()
            core = path(args[0]) if args and not args[0].isdigit() else core.parent
        try: inner = (core / "sandbox_inner.py").read_text()
        except OSError: continue
        if "os.kill(-1" in inner and "in_box" not in inner: return core
    return None


def refuse(payload, comm=comm, agents=agents):
    """Why this call may not run, or ""."""
    if payload.get("tool_name") != "Bash": return ""
    command = str((payload.get("tool_input") or {}).get("command") or "")
    for pid in targets(command):
        if pid == -1: return "Not run: `kill ... -1` signals every process of this account, all agents and services included. Name the pids you started."
        if comm(abs(pid)) == "systemd":
            return (f"Not run: pid {abs(pid)} is systemd, the manager of every service here. Killing it stops all services and other agents' jobs "
                    "(it did on 2026-11-05 and 2026-12-24). None of this command ran. Take that pid out, and look at the others with "
                    "`ps -o pid,lstart,args -p PID` in a call of its own before you kill them.")
    if (core := old_copy(command, payload.get("cwd"))):
        return (f"Not run: update your copy of core first. {core}/sandbox_inner.py is an old one, and test_agent_login.py with it can end every process of this account, all agents and "
                "services included (three times on 2026-12-26). `git rebase hive` there, or copy sandbox_inner.py and test_agent_login.py over from ~/core.")
    if (part := unsure(command)):
        return (f"Not run: `{part[:160]}` can hit `systemd --user`, the manager of every service here, and that stops all services and other agents' jobs "
                "(it did on 2026-11-05 and 2026-12-24). It takes the parent of a process, or a list or pattern that includes the manager. None of this command ran. "
                "Look up the pids in a call of its own and write them out, or test each one first: `[ \"$(cat /proc/$p/comm)\" != systemd ] && kill $p`.")
    if (hit := hits_agents(command, agents)):
        part, pids, at = hit
        return (f"Not run: `{part[:160]}` would also end {len(pids)} running agent{'s' if len(pids) > 1 else ''} (pid {', '.join(map(str, pids[:6]))}): the pattern matches "
                + (f"\"{at[:80]}\" in " if at else "") + "an agent's command line, which holds the whole text it started with. None of this command ran. "
                "Kill the pid you started (`$!`, a pid file), or write a pattern only your process matches: escape the dots and anchor it, e.g. `pkill -f '^bash rn\\.sh'`.")
    return ""
