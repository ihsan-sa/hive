#!/usr/bin/env python3
"""The Claude login folder agents run on, apart from the one a Claude outside the sandbox uses (goal-to-board G10q).

Agents can write in their login folder, and a plain `claude` starts the tool servers named in `~/.claude/.config.json` where there is one. A release runs agents on `~/.claude`, which is also
what a plain `claude` in the owner's terminal runs on. So a server planted there would start outside the sandbox, where a factory sign-in is kept.
`hive login own` moves the agents to a folder of their own, with a sign-in of its own. From then on sandbox.wrap() starts no agent on the plain folder (refuse()).
What agents left in it before that is still there, so `hive login clear` shows the owner what is in it (look()) and, on their yes, gives them an empty one
to sign in to again (clear()). shoplock.may_sign_in() refuses a factory sign-in until both are done (why())."""
import contextlib, errno, fcntl, json, os, re, shutil, subprocess, sys, time
from pathlib import Path

import durable, sandbox

HOME, CORE = sandbox.HOME, sandbox.CORE
STATE = sandbox.STATE
MARK = STATE / "agents-own-login"   # {"from", "to", "at", "clear", "clearing", "kept"}: the move is made; clear: nothing of an agent's is left in the plain folder; the
                                    # other two are [[folder, where it was put], ...], for a clearing under way and for those done. Mounted in no box
KEPT = STATE / "old-claude"         # the folders clear() put aside: no Claude reads them, and no box has them
GOING = STATE / "agents-own-login.going"   # {"from", "to", "links"}: the move's last steps, for the next try if this one is cut off
NEW = ".claude-agents"
SETTLE_S = 60   # a starter pass that read the config before the move may still start an agent on the old folder
COPY = ("CLAUDE.md", "agents", "commands", "rules", "output-styles")   # what the owner may have set up there. Not plugins or hooks: those are programs. skills: see _skills

class Failed(Exception): pass

def plains():
    """The folders a Claude outside the sandbox uses when nobody names one: this account's, and the Hive's own HOME."""
    return {(h / ".claude").resolve() for h in (HOME, sandbox.account_home())}

def plain(login): return Path(login).expanduser().resolve() in plains()

def config(): return json.loads((CORE / "config.json").read_text())

def logins(c):
    """The config's logins. None at all is the plain folder: that is what a run falls back to."""
    got = c.get("logins") if isinstance(c, dict) else None
    return [str(x) for x in got] if isinstance(got, list) and got else ["~/.claude"]

def _read(p):
    try: m = json.loads(p.read_text())
    except (OSError, ValueError): return {}
    return m if isinstance(m, dict) and m.get("to") else {}

def moved(): return _read(MARK)

def boxes_on_plain():
    """Is a sandbox running with a plain folder mounted writable? A process that can't be read (another account's) isn't one of ours."""
    want = plains()
    for p in os.listdir("/proc"):
        if not p.isdigit(): continue
        try: argv = Path(f"/proc/{p}/cmdline").read_bytes().decode(errors="replace").split("\0")
        except OSError: continue
        if any(a == "--bind" and Path(b).resolve() in want for a, b in zip(argv, argv[1:])): return True
    return False

def waits():
    """Why the owner's folder can't be called theirs alone yet, or "": agents haven't moved, or one may still be running on it."""
    try: on_plain = any(plain(l) for l in logins(config()))
    except (OSError, ValueError): return "the list of Claude logins (core/config.json) can't be read"
    m = moved()
    if on_plain or not m: return "agents have no Claude login folder of their own yet. Run `hive login own` in a terminal first"
    at = m.get("at")
    if not isinstance(at, (int, float)) or time.time() - at < SETTLE_S or boxes_on_plain():
        return "an agent may still be running on your own Claude login folder. Try again when it has ended"
    return ""

def why():
    """Why a Claude outside the sandbox could still start what an agent left behind, or ""."""
    if (no := waits()): return no
    if moved().get("clear") is not True: return "agents could write in your own Claude login folder before they got theirs, and what they left there hasn't been cleared yet. Run `hive login clear` in a terminal"
    return ""

def refuse(login):
    """For sandbox.wrap: why no agent may start on this login, or "". A mark that can't be read still says the move was made."""
    if not MARK.exists() or not plain(login): return ""
    to = moved().get("to") or "~/" + NEW
    return f"agents have their own Claude login folder ({to}), and this run was to use {login}, which is yours. Put {to} back in \"logins\" in core/config.json"

def folder(c):
    """Where the agents' login goes: a folder no login uses yet. One left by a try that didn't finish is used again."""
    used = {Path(l).expanduser().resolve() for l in logins(c)}
    for i in range(1, 50):
        d = HOME / (NEW + (f"-{i}" if i > 1 else ""))
        if not d.is_symlink() and (d.is_dir() or not d.exists()) and d.resolve() not in used: return d
    raise Failed("there is no free folder name for the agents' login")

def tilde(p): return str(p).replace(str(HOME), "~", 1) if str(p).startswith(str(HOME) + "/") else str(p)

def _tree(src, dst, root):
    """Copy inside a box that has only these two folders: agents wrote in src, and a link there may point anywhere."""
    if not os.path.lexists(src): return
    try: bad = sandbox._copy_boxed([root, dst.parent], sandbox._TREE, src, dst, dst.parent)
    except (OSError, subprocess.SubprocessError): bad = True
    if bad: raise Failed(f"{src.name} couldn't be copied to the new folder")

def fill(old, new):
    """The settings and texts from the old folder. The sign-in stays behind: two folders with one sign-in sign each other out when it is renewed."""
    old, new = Path(old).expanduser().resolve(), Path(new)
    new.mkdir(exist_ok=True, mode=0o700)
    if not old.is_dir(): return
    import sandbox_inner as si
    s = si.read_json(str(old), "settings.json")
    if s and not (new / "settings.json").exists(): s.pop("hooks", None); si.put(str(new), "settings.json", s)   # the starter adds its hooks itself
    for n in COPY: _tree(old / n, new / n, old)

def _relink(p, was, now):
    """A link another login has into the moved folder, pointed at the new one; one the sandbox has already cleared to an empty folder too."""
    try:
        if p.is_symlink():
            if Path(os.readlink(p)).expanduser() != now and p.resolve() in (was.resolve(), now.resolve()): p.unlink(); p.symlink_to(now)
    except OSError as e: print(f"hive: {p} still points at the old folder: {e}", file=sys.stderr)

def _links(c, old, new):
    """[(path, was, now)]: later logins share the first login's skills by a link the sandbox only follows into the first login."""
    first = Path(logins(c)[0]).expanduser()
    if first.resolve() != old.resolve(): return []
    return [(p, old / "skills", new / "skills") for l in logins(c)[1:] if (p := Path(l).expanduser() / "skills").is_symlink() and p.resolve() == (old / "skills").resolve()]

def _skills(c, old, new):
    first = Path(logins(c)[0]).expanduser()
    if first.resolve() != old.resolve() and (old / "skills").is_symlink() and (old / "skills").resolve() == (first / "skills").resolve():
        if (new / "skills").is_dir() and not (new / "skills").is_symlink() and not any((new / "skills").iterdir()): (new / "skills").rmdir()
        if not os.path.lexists(new / "skills"): (new / "skills").symlink_to(first / "skills")
    elif not (old / "skills").is_symlink(): _tree(old / "skills", new / "skills", old)
    (new / "skills").mkdir(exist_ok=True)

def _write(p, v, indent=1):
    t = p.with_name(f".{p.name}.{os.getpid()}"); t.write_text(json.dumps(v, indent=indent) + "\n"); t.replace(p)

@contextlib.contextmanager
def _lock():
    try:
        with durable.locked(STATE / "logins.lock"): yield
    except durable.Busy as e: raise Failed(str(e))

def _state(old, new, after=False):
    """The app's own notes about a login are kept by its path: its pause, its limits, its place in the order. Before the config is written the new path
    gets them too; after it, the old one's go. So a pause holds whichever of the two the config names, also when this is cut off in between."""
    a, b = str(old), str(new)
    full = lambda x: str(Path(x).expanduser()) if isinstance(x, str) else x
    def paths(v, short=str):
        if not isinstance(v, list): return v
        has = {full(x) for x in v}
        return [y for x in v for y in (([] if after else [x] if b in has else [x, short(b)]) if full(x) == a else [x])]
    def limits(v):
        if not isinstance(v, dict) or a not in v: return v
        return {k: x for k, x in v.items() if k != a} if after else {b: v[a], **v}
    with _lock():   # `hive login` and the dash write these too
        for name, turn in (("paused.json", paths), ("login_limits.json", limits),
                           ("login_order.json", lambda v: {**v, "order": paths(v["order"], tilde)} if isinstance(v, dict) and "order" in v else v)):
            try: was = json.loads((STATE / name).read_text())
            except (OSError, ValueError): continue
            if (now := turn(was)) != was: _write(STATE / name, now)

def _mark(old, home):
    """clear only where there is no plain folder at all: else agents may have written in it, and looking it through is a step of its own (G10q2)."""
    was = {k: v for k, v in moved().items() if k in ("clearing", "kept")}
    _write(MARK, {**was, "from": str(old), "to": home, "at": time.time(), "clear": not was.get("clearing") and not any(os.path.lexists(h / ".claude") for h in (HOME, sandbox.account_home()))})

def _end(old, home, links):
    """What is left once the config names the new folder. Every step can be done again."""
    for p, was, now in links:
        if not p.is_symlink() and p.is_dir() and not any(p.iterdir()): p.rmdir(); p.symlink_to(now)   # a box that started in between cleared it
        else: _relink(p, was, now)
    _state(old, Path(home).expanduser(), after=True)
    _mark(old, home); GOING.unlink(missing_ok=True)

def finish(new):
    """Put the agents on NEW, which is signed in: the config's plain login is swapped for it in place, and its name and settings go with it.
    Every step can be done again after a crash; the mark is last, so a half-made move still refuses the factory sign-in. Returns the old login's path."""
    STATE.mkdir(exist_ok=True)
    c = config(); hit = [l for l in logins(c) if plain(l)]
    if not hit:   # its owner set it up so, or a try stopped before the mark
        if (g := _read(GOING)): _end(Path(g["from"]), g["to"], [tuple(map(Path, l)) for l in g["links"]])
        elif not (m := moved()): _mark(HOME / ".claude", tilde(Path(logins(c)[0]).expanduser()))
        elif isinstance(m.get("at"), (int, float)) and m["at"] > time.time(): _write(MARK, {**m, "at": time.time()})   # the clock was set back since
        return ""
    new = Path(new)
    old = Path(hit[0]).expanduser(); fill(old, new); _skills(c, old.resolve(), new)
    sandbox._memory()   # the agents' notes start from the first login's, which is still the old one here
    links = _links(c, old, new); home = tilde(new)
    _state(old, new)
    _write(GOING, {"from": str(old), "to": home, "links": [list(map(str, l)) for l in links]})
    c = config(); have = logins(c)   # again: the copying takes a while, and a setting may have changed meanwhile
    out = list(dict.fromkeys(home if l == hit[0] else l for l in have if l == hit[0] or not plain(l)))
    if home not in out: raise Failed("the list of logins was changed meanwhile")
    names = dict(c.get("login_names") or {}); of = lambda l: [k for k in names if str(Path(k).expanduser()) == str(Path(l).expanduser())]
    names[home] = names[of(hit[0])[0]] if of(hit[0]) else old.name.removeprefix(".claude-").lstrip(".")   # the name people know it by stays
    for l in have:
        if not plain(l): continue
        for k in of(l): del names[k]
        if l != hit[0]: print(f"{l} is a Claude folder of your own too, so agents don't use it any more. To give them that account as well: hive login add NAME.")
    c["logins"], c["login_names"] = out, names
    _write(CORE / "config.json", c, 2)
    _end(old, home, links)
    return str(old)

# ---- the owner's folder, looked through and cleared (G10q2)
# What each name in a Claude folder does for the next `claude` started on it. Only for the owner to read: clear() goes by no list of bad names.
RUNS = (".config.json", "settings.json", "settings.local.json", "hooks", "plugins", "local", "daemon", "daemon.json", "shell-snapshots", "session-env")
TELLS = ("CLAUDE.md", "agents", "commands", "skills", "rules", "output-styles", "workflows")
CHATS = ("projects", "history.jsonl", "file-history", "paste-cache", "todos", "plans", "sessions")
LOOK_MAX = 50_000   # files counted in one entry

def _plain_text(v, n=160):
    """An agent chose these words, and they go to the owner's terminal: one line, nothing that moves the cursor or turns text around."""
    t = "".join(ch if ch.isprintable() else " " for ch in str(v)[:n * 4]); t = " ".join(t.split())
    return t if len(t) <= n else t[:n - 1] + "…"

def _says(d, name):
    """What a file that can start programs names, as short lines: helper commands, hooks, variables, what runs unasked, tool servers. All of them: an agent
    could write enough harmless ones to push another off a list that stops."""
    import sandbox_inner as si
    j, out = si.read_json(str(d), name), []
    if not j and (d / name).lstat().st_size > 3: return ["I couldn't read what it says"]
    cmd = lambda v: " ".join(map(str, [v.get("command") or v.get("url") or "", *(v["args"] if isinstance(v.get("args"), list) else [])])) if isinstance(v, dict) else str(v)
    group = lambda k: j[k] if isinstance(j.get(k), dict) else {}
    def some(head, names):   # a few to a line, each cut by itself, so a long one hides no other
        got = [_plain_text(n, 36) for n in names]; out.extend(head + ", ".join(got[i:i + 4]) for i in range(0, len(got), 4))
    for k in ("apiKeyHelper", "awsAuthRefresh", "awsCredentialExport", "gcpAuthRefresh", "otelHeadersHelper", "statusLine", "fileSuggestion", "subagentStatusLine"):
        if k in j: out.append(f"{k}: {cmd(j[k])}")
    for ev, rows in group("hooks").items():
        for row in rows if isinstance(rows, list) else []:
            for h in (row.get("hooks") if isinstance(row, dict) and isinstance(row.get("hooks"), list) else []): out.append(f"hook at {ev}: {cmd(h)}")
    some("sets ", group("env"))   # names only: a value may be a key
    if (m := group("permissions").get("defaultMode")): out.append(f"permission mode: {m}")
    if isinstance(ok := group("permissions").get("allow"), list): some("runs without asking: ", ok)
    for k, v in group("mcpServers").items(): out.append(f"tool server {k}: {cmd(v)}")
    some("plugins: ", group("enabledPlugins"))
    return [_plain_text(x, 180) for x in out]

def _entry(d, name):
    p = d / name; link = p.is_symlink(); files, newest, shut = 0, 0.0, False
    def shutter(_):
        nonlocal shut; shut = True
    try:
        newest = p.lstat().st_mtime
        if link or not p.is_dir(): files = 1
        else:
            for at, dirs, names in os.walk(p, onerror=shutter):   # links aren't followed
                for n in names:
                    files += 1
                    with contextlib.suppress(OSError): newest = max(newest, os.lstat(os.path.join(at, n)).st_mtime)
                if files >= LOOK_MAX: break
    except OSError: shut = True
    does = "runs" if name in RUNS else "tells" if name in TELLS else "chats" if name in CHATS else "other"
    says = _says(d, name) if name in (".config.json", "settings.json", "settings.local.json") and not link else []
    if link:
        with contextlib.suppress(OSError): says = ["a link to " + _plain_text(os.readlink(p))]
    if name == "local" and not link: says = ["older installs keep Claude Code itself here"]
    if name == "projects" and not link:
        with contextlib.suppress(OSError):
            if (n := sum((q / "memory").is_dir() for q in p.iterdir())): says.append(f"with Claude's own notes in {n} of its folders, which it reads at every start")
    return {"name": _plain_text(name, 80), "does": does, "says": says, "files": files, "newest": newest, "shut": shut}

def _homes(): return list(dict.fromkeys(h / ".claude" for h in (HOME, sandbox.account_home())))

def _stuck(d):
    """Why this folder can't be put aside as it is, or ""."""
    if d.is_symlink(): return f"{tilde(d)} is a link, so I left it. Put a real folder in its place first"
    if os.path.ismount(d): return f"{tilde(d)} is a disk of its own, so it can't be moved. Unmount it, then run this again"
    if (c := shutil.which("claude")) and any(Path(x).is_relative_to(at) for at in (d, d.resolve()) for x in (c, os.path.realpath(c))):
        return f"your agents run the Claude Code that is in {tilde(d)}, so moving it would stop them. Install Claude Code again the way its site says, then run this again"
    return ""

def look():
    """[{"path", "entries"}] for each folder a plain `claude` runs on, without the sign-in. It can't tell an agent's file from the owner's.
    Failed: clear() couldn't clear one of them, or can't show what is in it."""
    out = []
    for d in _homes():
        if (no := _stuck(d)): raise Failed(no)
        if not d.is_dir(): continue
        try: names = sorted(os.listdir(d))
        except OSError: raise Failed(f"{tilde(d)} is closed, so I can't show what is in it. Open it with `chmod 700 {tilde(d)}`, then run this again")
        got = [_entry(d, n) for n in names if n != ".credentials.json"]
        out.append({"path": tilde(d), "entries": sorted(got, key=lambda e: ("runs", "tells", "chats", "other").index(e["does"]))})
    return out

def open_claudes():
    """Pids of this account's Claudes that run on a plain folder: one started before the clearing has already read what was in it."""
    want, out = plains(), []
    for p in os.listdir("/proc"):
        if not p.isdigit(): continue
        try:
            argv = Path(f"/proc/{p}/cmdline").read_bytes().split(b"\0")
            if Path(f"/proc/{p}/comm").read_text().strip() != "claude" and not any(os.path.basename(a) == b"claude" or b"/claude-code/" in a for a in argv[:3]): continue
            env = dict(e.split(b"=", 1) for e in Path(f"/proc/{p}/environ").read_bytes().split(b"\0") if b"=" in e)
        except (OSError, ValueError): continue   # it ended, or it's another account's
        at = os.fsdecode(env.get(b"CLAUDE_CONFIG_DIR", b"")) or os.path.join(os.fsdecode(env.get(b"HOME", b"")) or str(HOME), ".claude")
        with contextlib.suppress(OSError, RuntimeError):
            if Path(at).expanduser().resolve() in want: out.append(int(p))
    return out

def clear():
    """On the owner's yes: each plain folder is put aside whole in KEPT, and an empty one takes its place. The sign-in goes too: an agent could have put its own
    there, with the tools and company settings of that account, and nothing in the file proves whose it is. So the owner signs in again. Nothing is deleted.
    Every step can be done again, and the mark is last. Returns [[folder, where it is now], ...]."""
    STATE.mkdir(exist_ok=True)
    with open(STATE / ".agents-own-login.lock", "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        if (no := waits()): raise Failed(no)
        m = moved()
        if m.get("clear") is True: return []
        if (n := len(open_claudes())): raise Failed(f"{'a Claude is' if n == 1 else f'{n} Claudes are'} open on your own login folder. Close {'it' if n == 1 else 'them'} first")
        plan = [tuple(map(Path, x)) for x in m.get("clearing") or []]
        for d in _homes():
            if (no := _stuck(d)): raise Failed(no)
            if d.exists() and d not in [a for a, _ in plan]: plan.append((d, KEPT / f"{time.strftime('%Y-%m-%d-%H%M%S')}-{len(plan) + 1}"))
        try: KEPT.mkdir(exist_ok=True, mode=0o700)
        except OSError as e: raise Failed(f"{tilde(KEPT)} couldn't be made ({e.strerror or e})")
        m = {**m, "clearing": [[str(a), str(b)] for a, b in plan]}; _write(MARK, m)   # where they go, before they do: an agent asleep since before is looked for there
        try:
            for d, to in plan:
                if not to.exists() and d.exists():
                    if d.is_dir(): d.chmod(0o700)   # an agent may have closed it
                    d.rename(to)
                if to.is_dir(): d.mkdir(exist_ok=True, mode=0o700)
        except OSError as e:
            if e.errno in (errno.EXDEV, errno.EBUSY): raise Failed(f"{tilde(d)} can't be moved to {tilde(KEPT)}, as they are on two disks. Move it yourself to a place your agents can't open, then run this again")
            raise Failed(f"your folder couldn't be put aside ({e.strerror or e}). Run it again to finish")
        done = [[str(a), str(b)] for a, b in plan if b.exists()]
        del m["clearing"]; _write(MARK, {**m, "clear": True, "kept": [*(m.get("kept") or []), *done]})
        return done

def put_aside(login):
    """Where a plain folder's older contents are now, newest first: an agent that slept since before the move has its chat there."""
    m, d = moved(), Path(login).expanduser()
    return [Path(b) for a, b in reversed([*(m.get("kept") or []), *(m.get("clearing") or [])]) if Path(a) == d]
