"""The sandbox around a consumer install's agents (bubblewrap). See kb/consumer-sandbox.md.

Only with a ~/settings.json: without one on() is False, nothing here runs and the starter behaves as if this file weren't
there. "sandbox": "bare" in it is the person's explicit choice to go without. Anything else means on, and if the check fails
nothing starts: there is no quiet fallback.

Inside, ~ is its own folder (.sandbox/home), so whatever an agent writes to a dotfile is never read by anything outside.
Only what's listed below is mounted. There's no network but a proxy socket to broker.py, which also takes posts and steps.
"""
import contextlib, errno, fcntl, json, os, re, shlex, shutil, socket, struct, subprocess, sys, tempfile, threading, time
from pathlib import Path

HOME = Path.home()
CORE, STATE, RUN = HOME / "core", HOME / ".hive", HOME / "run"
SETTINGS, BOX_HOME, SOCKETS = HOME / "settings.json", HOME / ".sandbox" / "home", STATE / "broker"
CLEAR = STATE / "clear-before-bare"   # the installer writes it; see shoplock.py
INSIDE, PORT = "/run/sandbox", 31280
LOGIN = "/run/login"   # in the reviewer's box: the login folder agents write in. What its Claude runs on is a clean one, at the usual place
NAME = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")
SYSTEM = ("/usr", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/libx32", "/etc", "/opt",
          "/nix/store", "/nix/var/nix/profiles", "/gnu/store", "/run/current-system")
# Nix and Guix keep every program in a store, reached through /run/current-system and the profiles folder; elsewhere none of these exist and the
# loops skip them. Never /nix as a whole: read-only doesn't stop connect(), and through /nix/var/nix/daemon-socket the daemon, which is outside
# the box, would fetch URLs for an agent around the proxy.
READ_ONLY = ("core", "modules", "mcp.json", "mcp-tools", "board.jsonl", "log.jsonl", "memory.md", "run", "sessions", "files", "settings.json", ".local/bin", ".local/share/claude",
             ".hive/starter.json", ".hive/usage.json", ".hive/usage_5h.json", ".hive/usage_resets.json", ".hive/paused.json",
             ".hive/login_limits.json", ".hive/login_order.json", ".hive/provider_limits.json", ".hive/providers.json", ".hive/done", ".hive/killed",
             ".hive/thread-status.jsonl", ".hive/approvals", ".hive/focus.jsonl", ".hive/apps.json", ".hive/pause-ask",
             ".hive/zone", ".hive/zone.seen")  # zone, zone.seen: the owner's clock (zone.py), for the times agents write to them. apps.json: the owner's switch for their connected apps (apps.py). The bars the dash reads: the stop gate checks them; they are set through the broker
# .hive/pause-ask: a folder, so what the starter puts there shows at once in a box already up; a file it replaces (tiers.json) would stay the old one
# .hive/approvals: the cards (hive approve), set through the broker; the inbox reads them for a No's note, status for the box's own card check (G4)
WRITABLE = ("projects", "kb", "reports/drafts")  # reports/drafts: hive-report contribute; approvals stay in reports/, out of reach
# What a Claude run outside would load from a login folder: read-only in every box. `local` is where an older installer keeps the program itself.
LOGIN_READ_ONLY = ("settings.json", "settings.local.json", "CLAUDE.md", "skills", "agents", "commands", "plugins", "hooks", "rules", "output-styles", "workflows", "local", "daemon.json")
# What Claude Code writes there and runs without asking, in its own run or in one beside it: each box gets empty ones that end with it.
LOGIN_PRIVATE = ("shell-snapshots", "session-env", "rm-guard", "jobs", "daemon")
SLUG = re.sub(r"[^A-Za-z0-9]", "-", str(HOME))   # Claude Code's own name for the folder it keeps this home's sessions and memory in
JUDGE = re.compile(r"reviewer|warden|w[0-9a-f]{4}")   # the starter's names for the run that judges a step (broker.py WARDEN_NAME)
ENV_KEEP = {"PATH", "LANG", "LANGUAGE", "LC_ALL", "LC_CTYPE", "TERM", "TZ", "USER", "LOGNAME", "COLORTERM", "HIVE_NAME", "HIVE_DOOR", "CLAUDE_CONFIG_DIR", "CODEX_HOME", "KIMI_CODE_HOME",
            "ENABLE_CLAUDEAI_MCP_SERVERS", "OPENBLAS_NUM_THREADS", "CLAUDE_CODE_AUTO_COMPACT_WINDOW", "CLAUDE_CODE_DISABLE_FILE_MENTIONS", "CLAUDE_EFFORT", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_OAUTH_TOKEN"}
# The hardware modules' tool paths (a Hive's environment.d file: HIVE_TOOLS, HWDE_TOOLS_DIR, HWDE_KICAD_CLI, EDA_TOOLCHAIN, ...).
# Without them a boxed pcb-flow fell back to /usr/bin's KiCad 9 and /hive/tools (2026-12-03, kiln, 120315338f5d). Paths only:
# a name that reads like a key (HWDE_JLCPCB_SECRET, HWDE_MOUSER_API_KEY, ...) stays out.
TOOL_KEEP = {"HIVE_TOOLS", "EDA_TOOLCHAIN"}
TOOL_PREFIXES = ("HWDE_", "CHIP_FLOW_")
TOOL_SECRET = re.compile(r"KEY|SECRET|TOKEN|PASS|APPID|CLIENT|AUTH|COOKIE|CRED")

def tool_var(k):
    return k in TOOL_KEEP or (k.startswith(TOOL_PREFIXES) and not TOOL_SECRET.search(k))

def settings():
    """None without a settings.json (not a consumer install). A file that doesn't parse counts as defaults: on, power 2."""
    try: s = json.loads(SETTINGS.read_text())
    except FileNotFoundError: return None
    except (OSError, ValueError): return {}
    return s if isinstance(s, dict) else {}

def bare():
    """What settings.json says: run without the sandbox. No file says so too."""
    s = settings()
    return s is None or s.get("sandbox", "on") == "bare"

def on():
    """Agents run in the sandbox. A Hive installed with CLEAR stays boxed after the person chose bare until shoplock.go_bare() has deleted what a
    bare agent must not find; that removes CLEAR last, so nothing that asks here can start bare first."""
    return not bare() or os.path.lexists(CLEAR)

def power():
    """1, 2 or 3; 2 if unset. Something that isn't one of those is the most careful one."""
    p = (settings() or {}).get("power", 2)
    return p if p in (1, 2, 3) else 1

HOLDER_DIR, HOLDER_URL = "/run/demo-holder", "http://claude.holder"

def holder():
    """{"sock", "token"} on a demo Hive whose Claude calls go through the login holder (projects/demo-hives), else None.
    settings.json's login_holder names the socket (only one directly in HOLDER_DIR; the broker checks it again) and
    login_holder_token the Hive's dummy: it works only on that socket, so it is no secret. Only with the sandbox on:
    the holder is reached through the broker, and agents have no Claude sign-in of their own."""
    s = settings() or {}
    p, t = s.get("login_holder"), s.get("login_holder_token")
    if not on() or not isinstance(p, str) or not isinstance(t, str) or not re.fullmatch(r"[A-Za-z0-9_.-]{16,200}", t): return None
    if os.path.dirname(p) != HOLDER_DIR or not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,62}\.sock", os.path.basename(p)): return None
    return {"sock": p, "token": t}

def account_home():
    """The person's real home: a Hive inside their account has HOME set to its folder."""
    try: return Path((HOME / ".hive-account").read_text().strip())
    except OSError: return HOME

def bwrap():
    return shutil.which("bwrap")

def _flags():
    """What this bwrap has. --disable-userns can be there and still fail (needs a nested user namespace), so try it."""
    bw, out = bwrap(), ""
    try: out = subprocess.run([bw, "--help"], capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.SubprocessError): pass
    fl = {"size": "--size" in out, "nouserns": False}
    if "--disable-userns" in out:
        try: fl["nouserns"] = subprocess.run([bw, "--unshare-user", "--disable-userns", "--ro-bind", "/", "/", shutil.which("true") or "/bin/true"], capture_output=True, timeout=5).returncode == 0
        except (OSError, subprocess.SubprocessError): pass
    return fl

FLAGS = {}

def _python():
    return shutil.which("python3", path="/usr/bin:/bin") or sys.executable

def _filter():
    """A seccomp program, as a file bwrap reads, or None on a machine we don't ship for. A network namespace doesn't cover vsock, and under WSL or a VM that reaches the host
    outside any proxy, so socket(AF_VSOCK) is refused. io_uring can make sockets without that call, and other ABIs reach socket by another number: both refused, and programs fall back."""
    arch, sock, unshare, clone = {"x86_64": (0xC000003E, 41, 272, 56), "aarch64": (0xC00000B7, 198, 97, 220)}.get(os.uname().machine, (None,) * 4)
    if not arch: return None
    LD, JEQ, JGE, JSET, RET, ERR = 0x20, 0x15, 0x35, 0x45, 0x06, 0x00050000
    # A bwrap without a working --disable-userns (Ubuntu 22.04's 0.6.1) leaves nothing else stopping an agent making a nested user namespace, and with it more of the kernel to attack.
    # clone3 keeps its flags behind a pointer a filter can't read, so it's refused whole and libc falls back to clone. bwrap makes its own namespaces before this filter loads.
    old = not FLAGS.get("nouserns", True)
    code = [(LD, 0, 0, 4), (JEQ, "native", 0, arch), (RET, 0, 0, ERR | errno.ENOSYS), "native",
            (LD, 0, 0, 0), (JGE, "nosys", 0, 0x40000000), (JEQ, "nosys", 0, 425), (JEQ, "nosys", 0, 426), (JEQ, "nosys", 0, 427),
            *([(JEQ, "nosys", 0, 435), (JEQ, "flags", 0, clone), (JEQ, "flags", 0, unshare)] if old else []),
            (JEQ, 0, "allow", sock), (LD, 0, 0, 16), (JEQ, "family", "allow", socket.AF_VSOCK if hasattr(socket, "AF_VSOCK") else 40),
            *(["flags", (LD, 0, 0, 16), (JSET, "perm", "allow", 0x10000000), "perm", (RET, 0, 0, ERR | errno.EPERM)] if old else []),
            "allow", (RET, 0, 0, 0x7FFF0000), "nosys", (RET, 0, 0, ERR | errno.ENOSYS), "family", (RET, 0, 0, ERR | errno.EAFNOSUPPORT)]
    prog, at = [], {}
    for i in code:
        if isinstance(i, str): at[i] = len(prog)
        else: prog.append(i)
    prog = [(c, at[t] - n - 1 if t else 0, at[f] - n - 1 if f else 0, k) for n, (c, t, f, k) in enumerate(prog)]
    data = b"".join(struct.pack("=HBBI", *i) for i in prog)
    p = STATE / "sandbox.bpf"
    try:
        if p.read_bytes() == data: return p
    except OSError: pass
    STATE.mkdir(exist_ok=True); t = p.with_name(f"{p.name}.{os.getpid()}"); t.write_bytes(data); t.replace(p)
    return p

def prepare(name):
    """What a run needs outside before it starts: its socket folder and its own delivered file. Returns the folder."""
    if not NAME.fullmatch(name): raise ValueError(f"bad agent name {name!r}")
    d = SOCKETS / name
    d.mkdir(parents=True, exist_ok=True); d.chmod(0o700)
    (STATE / "delivered").mkdir(exist_ok=True); (STATE / "delivered" / name).touch()
    return d

def ensure_broker():
    """Start broker.py unless one holds its lock. It lives apart from the starter, so a starter restart leaves it serving running agents."""
    STATE.mkdir(exist_ok=True)
    with open(STATE / "broker.lock", "a") as f:
        try: fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB); fcntl.flock(f, fcntl.LOCK_UN)
        except OSError: return
    log = open(STATE / "broker.log", "a")
    subprocess.Popen([_python(), "-I", str(CORE / "broker.py")], cwd=HOME, stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True,
                     env={"HOME": str(HOME), "PATH": os.environ.get("PATH", "/usr/bin:/bin"), "LANG": os.environ.get("LANG", "C.UTF-8")})
    log.close()

def _first_login():
    """The first configured login: the one later logins share skills and helper types with."""
    try: return Path(json.loads((CORE / "config.json").read_text())["logins"][0]).expanduser().resolve()
    except (OSError, ValueError, KeyError, IndexError, TypeError): return None

def _copy_boxed(binds, code, *args):
    """Run this copy in a sandbox with only `binds` mounted. A login folder is writable from inside, so anything in it may be a link an agent left to
    somewhere else, and a copy done outside would follow it, reading a key or overwriting a dotfile. In here those places don't exist."""
    a = [bwrap(), "--unshare-all", "--new-session", "--die-with-parent"]
    for d in SYSTEM:
        if os.path.islink(d): a += ["--symlink", os.readlink(d), d]
        elif os.path.isdir(d) and d != "/etc": a += ["--ro-bind", d, d]
    for d in binds: a += ["--bind", str(d), str(d)]
    return subprocess.run([*a, "--", _python(), "-I", "-c", code, *map(str, args)], capture_output=True, text=True, timeout=120, env={"PATH": "/usr/bin:/bin"}).returncode

_COPY = r"""
import glob, os, re, shutil, sys
from urllib.parse import quote, unquote
def clear(root, path):
    # every folder below root as a real folder, and nothing at path
    here = root
    for part in os.path.relpath(path, root).split(os.sep)[:-1]:
        here = os.path.join(here, part)
        if os.path.islink(here) or (os.path.lexists(here) and not os.path.isdir(here)): os.unlink(here)
        os.makedirs(here, exist_ok=True)
    if os.path.islink(path) or (os.path.lexists(path) and not os.path.isdir(path)): os.unlink(path)
def one(src, dst, root):
    # a regular file or a folder of them; a link is left behind
    if os.path.islink(src): return
    try: os.chmod(src, os.stat(src).st_mode | (0o700 if os.path.isdir(src) else 0o600))   # an agent may have closed it
    except OSError: pass
    if os.path.isfile(src):
        clear(root, dst); shutil.rmtree(dst, ignore_errors=True); shutil.copyfile(src, dst); shutil.copystat(src, dst)
    elif os.path.isdir(src):
        clear(root, dst); os.makedirs(dst, exist_ok=True)
        for n in os.listdir(src): one(os.path.join(src, n), os.path.join(dst, n), root)
"""
_MOVE = _COPY + r"""
sid, src, dst = sys.argv[1:]
if not re.fullmatch(r"[A-Za-z0-9_-]+", sid): sys.exit(2)
got = 0
for f in glob.glob(os.path.join(glob.escape(src), "projects", "*", sid + ".jsonl")):
    if os.path.islink(f) or not os.path.isfile(f) or os.path.islink(os.path.dirname(f)): continue
    to = os.path.join(dst, os.path.relpath(f, src)); one(f, to, dst); got += 1
    if os.path.isdir(f[:-6]): one(f[:-6], to[:-6], dst)
sys.exit(0 if got else 1)
"""
_MERGE = _COPY + r"""
login, slug, mem = sys.argv[1:]
src = os.path.join(login, "projects", slug, "memory")
if any(os.path.islink(p) for p in (src, os.path.dirname(src), os.path.join(login, "projects"))) or not os.path.isdir(src): sys.exit(0)
os.chmod(src, 0o700); moved, failed = {}, 0
plain = lambda p: os.path.isfile(p) and not os.path.islink(p)
def text(p):
    if not plain(p): return ""
    with open(p, errors="replace") as f: return f.read()
def same(a, b):   # is everything in a in b already? Links are left behind, so they don't count
    if os.path.isdir(a) and os.path.isdir(b) and not os.path.islink(b):
        os.chmod(a, os.stat(a).st_mode | 0o700); return all(os.path.islink(os.path.join(a, n)) or same(os.path.join(a, n), os.path.join(b, n)) for n in os.listdir(a))
    if not (plain(a) and plain(b)): return False
    with open(a, "rb") as f, open(b, "rb") as g: return f.read() == g.read()
for n in sorted(os.listdir(src), key=lambda n: n == "MEMORY.md"):   # the index last: it names a note by the name the note got
    a, b = os.path.join(src, n), os.path.join(mem, n)
    try:
        if os.path.islink(a): continue
        os.chmod(a, os.stat(a).st_mode | (0o700 if os.path.isdir(a) else 0o600))
        if n == "MEMORY.md":
            if not plain(a): continue
            have, new = text(b), []
            for l in text(a).splitlines():
                l = re.sub(r"(\]\(<?(?:\./)?)([^/()#<>]+?)(?=[/)#>]| +[\"'])", lambda m: m[1] + (moved.get(m[2]) or quote(moved.get(unquote(m[2]), "")) or m[2]), l)
                if l.strip() and l not in have.splitlines(): new.append(l)
            if new:
                if not plain(b): clear(mem, b)
                with open(b, "a") as f: f.write(("" if have.endswith("\n") or not have else "\n") + "\n".join(new) + "\n")
            continue
        if os.path.lexists(b) and not same(a, b):   # another login's note of the same name: both stay
            stem, ext = os.path.splitext(n); stem += "-" + (re.sub(r"[^A-Za-z0-9]+", "-", os.path.basename(login)).strip("-") or "2"); i = 1
            while os.path.lexists(b) and not same(a, b): moved[n] = stem + (f"-{i}" if i > 1 else "") + ext; b = os.path.join(mem, moved[n]); i += 1
        if not os.path.lexists(b): one(a, b, mem)
    except OSError as x: failed += 1; print(n, x, file=sys.stderr)
sys.exit(3 if failed else 0)
"""
_TREE = _COPY + "one(sys.argv[1], sys.argv[2], sys.argv[3])\n"

def move_session(sid, src, dst):
    """The starter's move_session for a sandboxed install. False if there's nothing to copy."""
    import agentlogin
    dst = Path(dst).resolve(); dst.mkdir(parents=True, exist_ok=True)
    for d in (Path(src), *agentlogin.put_aside(src)):   # the owner's old folder is put aside once it's cleared
        try:
            if d.is_dir() and _copy_boxed([d.resolve(), dst], _MOVE, sid, d.resolve(), dst) == 0: return True
        except (OSError, subprocess.SubprocessError): pass
    return False

def _memory():
    """The agents' memory, shared by every login. It lives outside them: a folder inside a login can be swapped for a link by any agent on that login,
    in the moment between looking at it and mounting it. The first time, it starts with what the first login has."""
    m = HOME / ".sandbox" / "memory"
    if not m.is_dir():
        m.mkdir(parents=True)
        old = (_first_login() or HOME / ".nowhere") / "projects" / SLUG / "memory"
        if old.is_dir() and not old.is_symlink():
            try: _copy_boxed([old.resolve(), m], _TREE, old.resolve(), m, m)
            except (OSError, subprocess.SubprocessError): pass
    was, done = str(HOME).replace("/", "-"), HOME / ".sandbox" / "memory-merged"
    if was != SLUG and not done.exists():
        # A home with a dot or an underscore in it: this folder was mounted under a name Claude Code doesn't use, so agents' notes went to each login's own.
        try: logins = [Path(l).expanduser().resolve() for l in json.loads((CORE / "config.json").read_text())["logins"]]
        except (OSError, ValueError, KeyError, TypeError): logins = None   # not told which: tried again at the next start
        try:
            if logins is not None and not [l for l in logins if l.is_dir() and _copy_boxed([l, m], _MERGE, l, SLUG, m)]: done.touch()   # a list: every login has its turn
        except (OSError, subprocess.SubprocessError): pass   # tried again at the next start
    return m

def _unlink_links(root, rel, folders=False):
    """rel and its parents below root as a box needs them, whatever an agent left there: no link (nothing should resolve through one), no folder shut to us, and
    nothing of the wrong kind, since no box could start with it there. That is put aside, never deleted. In the shared home the right kind is what HOME has, and
    what is right stays where it is: moving it takes it from every box that's running. folders=True: every part is a folder (a login's)."""
    STATE.mkdir(parents=True, exist_ok=True); here = Path(root)
    with open(STATE / ".box-paths.lock", "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)   # two boxes starting at once: the second mustn't put aside what the first has just put right
        for part in ("", *Path(rel).parts):
            here = here / part
            if part and here.is_symlink(): here.unlink(); continue
            if not here.exists(): continue
            last = bool(part) and here == Path(root) / rel; folder = folders or not last or (HOME / rel).is_dir()
            if here.is_dir() != folder and (folder or (HOME / rel).exists()): here.rename(here.with_name(f"{here.name}.aside-{time.time_ns()}"))
            elif here.is_dir() and here.stat().st_mode & 0o700 != 0o700: here.chmod(here.stat().st_mode & 0o7777 | 0o700)

ACCOUNTS = STATE / "login-accounts.json"   # {login: whose sign-in it holds}. Mounted in no box

def _env_sign_in(): return bool(os.environ.get("CLAUDE_CODE_OAUTH_TOKEN") or os.environ.get("ANTHROPIC_API_KEY"))

def pin(login, who=None, wait=True):
    """Whose sign-in this login holds: noted before the first box that could write in it, and by `hive login signin` (who). A copy is only ever made of that
    account's (sandbox_inner.whose says why). "" when there's none to note yet. wait=False: a company's account is looked up while the caller goes on."""
    import sandbox_inner as si
    login = str(Path(login).expanduser())
    def note(w):
        STATE.mkdir(exist_ok=True)
        with open(STATE / ".login-accounts.lock", "w") as f:
            fcntl.flock(f, fcntl.LOCK_EX); have = si.read_json(str(STATE), ACCOUNTS.name)
            if who is None and have.get(login): return have[login]
            si.put(str(STATE), ACCOUNTS.name, {**have, login: w}); return w
    if who is not None: return note(who)
    if (was := si.read_json(str(STATE), ACCOUNTS.name).get(login)): return str(was)
    now, o, _ = si.whose(login, lambda t: None)
    if not now and not o and _env_sign_in(): now = "none"   # it runs on the environment's; a file is an agent's
    if now: return note(now)
    if not o: return ""
    look = lambda: (i := si.org_of(o["accessToken"])) and note(f"org:{i}")   # the token read here, before the box starts, whatever is in the file by then
    if wait: return look() or ""
    threading.Thread(target=look, daemon=True).start(); return ""

def changed(login):
    """Is another account's sign-in in this login than the one noted? Asks nobody, so one company's for another's isn't seen here; it isn't used either."""
    import sandbox_inner as si
    login = str(Path(login).expanduser()); was = si.read_json(str(STATE), ACCOUNTS.name).get(login)
    if not on() or not was: return False
    now, o, _ = si.whose(login, lambda t: None)
    if was == "none": return bool(now or o) and not _env_sign_in()   # it ran on the environment's, and that's gone
    return not str(was).startswith("org:") if now is None else bool(now) and now != was

def status(login, own=False):
    """What `claude auth status` would say of a login, read from its files; {} if it isn't signed in. An agent may have written them, so only plain words.
    own=True: the login's own sign-in, whatever the environment holds."""
    import sandbox_inner as si
    login = str(Path(login).expanduser()); who, o, _ = si.whose(login, lambda t: None)
    if not who and not o: return {"loggedIn": True} if not own and _env_sign_in() else {}
    a = si.read_json(login, ".claude.json").get("oauthAccount"); e = a.get("emailAddress") if isinstance(a, dict) else None
    return {"loggedIn": True, "email": e if isinstance(e, str) and re.fullmatch(r"[\w.+-]{1,64}@[\w.-]{1,190}", e, re.A) else None, "subscriptionType": (o or {}).get("subscriptionType")}

def _clean_login(d):
    """The reviewer's: an empty folder that sandbox_inner fills from the real one, at LOGIN, with the sign-in alone (its --login). The settings are the ones no
    agent can write. Its session goes to the real folder, where the app and a move to another login look for one; no agent's memory is in there."""
    d = Path(d); d.mkdir(parents=True, exist_ok=True)
    s, mem = d / "settings.json", Path("projects") / SLUG / "memory"
    _unlink_links(d, mem, True); (d / mem.parent).mkdir(parents=True, exist_ok=True)   # a mount in every agent's box (_login), so none can swap it for a link
    if s.is_symlink(): s.unlink()
    if not s.exists(): s.write_text("{}\n")
    held = [x for q in (Path("projects"), mem.parent) for x in ("--bind", str(d / q), f"{LOGIN}/{q}")]   # it can't rename them either
    return ["--bind", str(d), LOGIN, *held, "--tmpfs", f"{LOGIN}/{mem}", *(["--size", str(64 << 20)] if FLAGS["size"] else []), "--tmpfs", str(d),
            "--ro-bind", str(s), str(s), "--dir", str(d / "projects"), "--bind", str(d / mem.parent), str(d / mem.parent), "--tmpfs", str(d / mem)]

def _login(d, keep=(), judge=False):
    """A run's login folder, writable: Claude Code refreshes its sign-in there. Other logins aren't mounted.
    What a run outside would load is read-only, and made if it's missing, so it's a mount in every run and no agent can ever swap it for a link.
    A later login's skills and helper types (agents/) are links to the first login's, which are that kind of folder. So this mounts a link's checked target,
    never the link. Until 2026-12-31 the agents link was swapped for an empty folder, so 9 in 10 helpers got the big built-in type (hive-meta L229f)."""
    d, args = Path(d), []
    d.mkdir(parents=True, exist_ok=True)
    args += ["--bind", str(d), str(d)]
    mem = Path("projects") / SLUG / "memory"
    _unlink_links(d, mem, True); (d / mem.parent).mkdir(parents=True, exist_ok=True)
    for p in (d / "projects", d / mem.parent): args += ["--bind", str(p), str(p)]   # a mount can't be renamed: no agent can put a link there for the next box to follow
    args += ["--tmpfs", str(d / mem)] if judge else ["--bind", str(_memory()), str(d / mem)]
    first, shared = _first_login(), set()
    for rel in ("skills", "agents"):   # what the starter links to the first login's (hook_inbox)
        if not (d / rel).is_symlink(): continue
        t = (d / rel).resolve()
        if first and first != d.resolve() and t == first / rel and t.is_dir(): shared.add(rel); args += ["--ro-bind", str(t), str(t)]
        else: (d / rel).unlink()
    for rel in LOGIN_READ_ONLY + tuple(keep):
        p = d / rel
        if rel in shared: continue
        if p.is_symlink(): p.unlink()
        if not p.exists():
            if "." not in rel: p.mkdir(parents=True, exist_ok=True)
            else: p.write_text("{}\n" if rel.endswith(".json") else "")
        args += ["--ro-bind", str(p), str(p)]
    for rel in LOGIN_PRIVATE:
        p = d / rel
        if p.is_symlink(): p.unlink()
        p.mkdir(parents=True, exist_ok=True)
        args += ["--tmpfs", str(p)]
    return args

def ready(name, wait=3.0):
    """Wait for the broker to have this run's sockets (it looks every 0.1 s). True if it has."""
    f, t = SOCKETS / name / "ctl.sock", time.time() + wait
    while time.time() < t:
        try:
            with socket.socket(socket.AF_UNIX) as s: s.connect(str(f))
            return True
        except OSError: time.sleep(0.05)
    return False

SIGNIN_URL = "https://platform.claude.com/"   # where Claude Code renews a sign-in. This only asks for the front page, and sends nothing of the login's
NET_HOLD_S, NET_STEADY_S, NET_EVERY_S, NET_FRESH_S = 90, 5, 1, 5   # the starter's rule (net_waits there)

def net_try():
    """Does the sign-in server answer? Any answer counts, an error page too, and so does a certificate this Python doesn't know (a company's proxy)."""
    import ssl, urllib.error, urllib.request
    try: urllib.request.urlopen(urllib.request.Request(SIGNIN_URL, method="HEAD"), timeout=3).close()
    except urllib.error.HTTPError: return True
    except Exception as e: return isinstance(getattr(e, "reason", e), ssl.SSLCertVerificationError)
    return True

def net_steady(login):
    """Before a renewal: wait until the sign-in server has answered for NET_STEADY_S on end, NET_HOLD_S at most. A renewal whose answer is lost signs the
    login out. Over at once when the login no longer needs one: an agent's own Claude may have renewed it."""
    from sandbox_inner import due
    now, good, stop = time.monotonic, [0.0, 0.0], threading.Event()   # good: the first and last answer in a row
    def slept(): m = now(); return time.clock_gettime(time.CLOCK_BOOTTIME) - m, time.time() - m   # two signs of a machine's sleep, as in the starter's note_sleep
    def tries():   # beside the wait: looking up a name can hang for longer than the limit
        while not stop.is_set():
            ok, t = net_try(), now()
            good[:] = [0.0, 0.0] if not ok else [good[0] if good[0] and t - good[1] <= NET_FRESH_S else t, t]
            stop.wait(NET_EVERY_S)
    threading.Thread(target=tries, daemon=True).start()
    start, was = now(), slept()
    try:
        while due(login):
            t, s = now(), slept()
            if s[0] - was[0] > 5 or s[1] - was[1] > 5: start, good[:] = t, [0.0, 0.0]   # it slept: the network has to show itself again
            was, (first, last) = s, tuple(good)
            if first and last - first >= NET_STEADY_S and t - last < NET_FRESH_S or t - start >= NET_HOLD_S: return
            time.sleep(0.2)
    finally: stop.set()

_RENEW, _RENEW_LOCK = {}, threading.Lock()
RENEWAL = ("claude", "-p", "/cost", "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence")

def renew(login, wait=45):
    """Have Claude Code renew this login's sign-in if it's about to run out. A copy of a sign-in can't renew itself, and `claude -p /cost` does it with no
    model asked (`claude auth status` doesn't, once the login has been used). In an agent's box, since the folder is agents' to write. Never killed: a renewal cut off before it's saved signs the login out."""
    from sandbox_inner import due
    login = str(Path(login).expanduser())
    with _RENEW_LOCK: lock, last = _RENEW.setdefault(login, (threading.Lock(), [0.0]))
    with lock:   # a second caller waits, then finds it done
        if not due(login) or time.time() - last[0] < 60: return
        net_steady(login)
        if not due(login): return
        last[0] = time.time()
        prepare("renewal"); ensure_broker(); ready("renewal")
        a, e = wrap(list(RENEWAL), {"PATH": f"{os.environ.get('PATH', '/usr/bin:/bin')}:{HOME}/.local/bin", "CLAUDE_CONFIG_DIR": login}, "renewal")
        p = subprocess.Popen(a, env=e, cwd=HOME, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        try:
            p.wait(wait)
            if due(login): print(f"hive: the sign-in in {login} is about to run out and Claude Code didn't renew it (exit {p.returncode})", file=sys.stderr)
        except subprocess.TimeoutExpired: threading.Thread(target=p.wait, daemon=True).start()

@contextlib.contextmanager
def _folder(kind):
    """A private folder that goes when the caller is done, and the ones a killed caller left."""
    STATE.mkdir(exist_ok=True)
    for old in STATE.glob("clean-*-*-*"):
        try: os.kill(int(old.name.split("-")[2]), 0)
        except ProcessLookupError: shutil.rmtree(old, ignore_errors=True)
        except (OSError, ValueError, IndexError, OverflowError): pass
    d = Path(tempfile.mkdtemp(prefix=f"clean-{kind}-{os.getpid()}-", dir=STATE))
    try: yield d
    finally: shutil.rmtree(d, ignore_errors=True)

@contextlib.contextmanager
def outside(login, renew_first=True):
    """`with outside(login) as d:` the CLAUDE_CONFIG_DIR for a Claude the Hive runs outside the sandbox. An agent can write in the login folder, and Claude
    Code runs what some files there name, so this is a new one with the sign-in alone. renew_first=False for a short call somebody waits on: a renewal can
    take over two minutes on a bad network, and the next run does it. With the sandbox off it's the login: agents aren't kept from anything then."""
    if not on(): yield str(Path(login).expanduser()); return
    import sandbox_inner as si
    login, stop = str(Path(login).expanduser()), threading.Event()
    with _folder("login") as d:
        def ask():
            try: renew(login)
            except Exception as x: print(f"hive: the sign-in in {login} couldn't be renewed: {x}", file=sys.stderr)   # what's there may still do
        if renew_first and si.due(login): ask()
        who = pin(login); was, _ = si.clean_login(login, str(d), who)
        t = threading.Thread(target=si.keep_login, args=(login, str(d), who, was, ask, stop), daemon=True); t.start()
        try: yield str(d)
        finally: stop.set(); t.join(3)

@contextlib.contextmanager
def signing_in(login):
    """`with signing_in(login) as d:` the CLAUDE_CONFIG_DIR for `claude auth login`: it opens a browser, and the login folder can say which program that is.
    It signs in to a new folder, and the sign-in is moved into the login after."""
    if not on(): yield str(Path(login).expanduser()); return
    import sandbox_inner as si
    with _folder("signin") as d:
        yield str(d)
        login = Path(login).expanduser(); login.mkdir(parents=True, exist_ok=True, mode=0o700)
        if si.take_login(str(d), str(login)):   # whoever signs in here says whose it is from now on. No agent has written in d
            acc = si.read_json(str(d), ".claude.json").get("oauthAccount"); org = acc.get("organizationUuid") if isinstance(acc, dict) else None
            pin(login, si.whose(str(d), lambda t: si.org_of(t) or org)[0] or "")

def _tool(name, env):
    """Mounts for a program installed in the account but outside this home: ~/.local/bin/claude when the Hive is in a folder of the account, or nvm.
    Only the program's own folder, and for a node package the global packages and node. Never the prefix: ~/.local holds much else."""
    p = shutil.which(name, path=env.get("PATH"))
    if not p: return []
    p, r = Path(p), Path(p).resolve()
    if any(r.is_relative_to(q) for q in (HOME, *SYSTEM)): return []
    pkgs = next((q for q in r.parents if q.name == "node_modules" and q.parent.name == "lib"), None)
    a = ["--ro-bind", str(pkgs or r.parent), str(pkgs or r.parent)]
    if pkgs and (node := pkgs.parent.parent / "bin" / "node").exists(): a += ["--ro-bind", str(node.resolve()), str(node)]
    if p != r and not p.is_relative_to(HOME): a += ["--symlink", str(r), str(p)]  # a link, not a copy of the file: node finds a package's files from the real path
    return a

def wrap(argv, env, name, box_home=None, sockets=None):
    """(argv, env) for this command inside the sandbox. No --die-with-parent: agents outlive a starter restart.
    The reviewer that judges steps gets a box no agent has written in: an empty home that ends with it, a clean login folder, no agents' memory, and none of the tool
    servers, skills or CLAUDE.md files that Claude Code picks up on its own. Its word lets a script out, so code of an agent's in there could give it."""
    judge = bool(JUDGE.fullmatch(name))
    if judge and os.path.basename(argv[0]) == "claude": argv = [argv[0], "--strict-mcp-config", "--disable-slash-commands", *argv[1:]]
    bw = bwrap()
    if not FLAGS: FLAGS.update(_flags())
    box_home, sockets = Path(box_home or BOX_HOME), Path(sockets or prepare(name))
    box_home.mkdir(parents=True, exist_ok=True)
    for w in WRITABLE: (HOME / w).mkdir(parents=True, exist_ok=True)
    try: (HOME / ".hive" / "approvals").mkdir(parents=True, exist_ok=True); (HOME / ".hive" / "pause-ask").mkdir(exist_ok=True); (HOME / ".hive" / "thread-status.jsonl").touch(); (HOME / ".hive" / "focus.jsonl").touch()  # bound as a file: it must be there, or the box reads its own
    except OSError: pass
    # The board and the log are bound as files too. On a fresh install the warm agent's box starts before the first post, when there is no
    # board yet: --ro-bind-try then binds nothing, the box never sees the person's question, its status call fails and it posts the answer
    # two or three times (projects/everyday E12c). An empty file keeps the bind.
    for f in ("board.jsonl", "log.jsonl", "memory.md"):  # memory.md: read-only in the box, so a direct write fails instead of landing in the box's own home (E39)
        try: (HOME / f).touch()
        except OSError: pass
    # The same for ~/files: the first upload makes it, after the warm box is up, so the person's first attachment was never seen (E25, t25).
    try: (HOME / "files").mkdir(exist_ok=True)
    except OSError: pass
    for r in READ_ONLY + WRITABLE + (".cache/hive-tmp",): _unlink_links(box_home, r)  # a link left in the shared home would send a mount somewhere else
    size = ["--size", str(2 << 30)] if FLAGS["size"] else []
    bpf = _filter()
    a = [bw, "--unshare-user", "--unshare-all", "--new-session", *(["--disable-userns"] if FLAGS["nouserns"] else []), *(["--seccomp", "9"] if bpf else [])]
    for d in SYSTEM:
        if os.path.islink(d): a += ["--symlink", os.readlink(d), d]
        elif os.path.isdir(d): a += ["--ro-bind", d, d]
    a += ["--dev", "/dev", "--proc", "/proc", *size, "--tmpfs", "/dev/shm", *size, "--tmpfs", "/tmp", "--tmpfs", "/var", "--dir", "/var/tmp"]
    a += [*(["--size", str(512 << 20)] if judge and FLAGS["size"] else []), *(["--tmpfs", str(HOME)] if judge else ["--bind", str(box_home), str(HOME)]), "--dir", str(HOME / ".cache" / "hive-tmp")]
    for r in READ_ONLY: a += ["--ro-bind-try", str(HOME / r), str(HOME / r)]
    for w in WRITABLE: a += ["--bind", str(HOME / w), str(HOME / w)]
    for t in dict.fromkeys(("claude", argv[0])): a += _tool(t, env)
    if (STATE / "delivered" / name).exists(): a += ["--bind", str(STATE / "delivered" / name), str(STATE / "delivered" / name)]
    if env.get("CLAUDE_CONFIG_DIR"):
        import agentlogin
        if (no := agentlogin.refuse(env["CLAUDE_CONFIG_DIR"])): raise RuntimeError(no)   # every run in a sandbox comes through here
    if env.get("CLAUDE_CONFIG_DIR") and not judge: pin(env["CLAUDE_CONFIG_DIR"], wait=False)   # before this box can write in it
    for k in ("CLAUDE_CONFIG_DIR", "CODEX_HOME", "KIMI_CODE_HOME"):
        if env.get(k): a += _clean_login(env[k]) if judge and k == "CLAUDE_CONFIG_DIR" else _login(env[k], ("config.toml", "hooks.json") if k == "CODEX_HOME" else (), judge)
    if env.get("CLAUDE_CONFIG_DIR") and (no := agentlogin.refuse(env["CLAUDE_CONFIG_DIR"])): raise RuntimeError(no)   # the move was made since: _login may have just made the folder
    a += ["--ro-bind", str(sockets), INSIDE, "--remount-ro", "/", "--chdir", str(HOME), "--"]
    a += [_python(), "-I", str(CORE / "sandbox_inner.py"), *(["--login", LOGIN, str(env["CLAUDE_CONFIG_DIR"]), pin(env["CLAUDE_CONFIG_DIR"])] if judge and env.get("CLAUDE_CONFIG_DIR") else []), f"{INSIDE}/egress.sock", str(PORT), "--", *argv]
    if bpf: a = ["/bin/sh", "-c", 'exec "$@" 9<"$0"', str(bpf), *a]  # sh only opens the file and becomes bwrap, whoever starts this and whatever it closes
    proxy = f"http://127.0.0.1:{PORT}"
    # ANTHROPIC_DEFAULT_<ALIAS>_MODEL: the starter sets these from config model_ids (what `fable`, `opus`, ... mean); without them
    # a run in the box falls back to whatever its CLI version thinks the alias is (2026-11-10: `@fable` came up on 5.1 after 5.2 was pinned)
    e = {k: v for k, v in env.items() if k in ENV_KEEP or k in env.get("_BOX_KEEP", "").split() or tool_var(k)
         or (k.startswith("ANTHROPIC_DEFAULT_") and k.endswith("_MODEL"))}
    e.update(HOME=str(HOME), TMPDIR=str(HOME / ".cache" / "hive-tmp"), HIVE_NAME=name, HIVE_BROKER=f"{INSIDE}/ctl.sock", DISABLE_AUTOUPDATER="1",
             HTTP_PROXY=proxy, HTTPS_PROXY=proxy, http_proxy=proxy, https_proxy=proxy, NO_PROXY="localhost,127.0.0.1", no_proxy="localhost,127.0.0.1")
    if judge: e.update(CLAUDE_CODE_DISABLE_CLAUDE_MDS="1", CLAUDE_CODE_DISABLE_AUTO_MEMORY="1", CLAUDE_CODE_DISABLE_FILE_MENTIONS="1")   # the last: `@path` in the text it judges attaches nothing
    return a, e

_CHECK_LOCK = threading.Lock()

def check_argv(cmd, read=(), write=()):
    """(argv, env) for a check an agent wrote (a `when:` gate) that something outside the sandbox has to run. An agent can write any goals.md, so run
    plainly the check would be a way out of the box: it could read every key in the account. Here it sees what an agent sees, all of it read-only, with no
    network, no login and no broker. Raises when there's no bwrap, and the caller counts that as a check that didn't pass.
    READ and WRITE are full paths of folders to show it besides, for a program that draws an agent's file: WRITE is where its result goes."""
    bw = bwrap()
    if not bw: raise OSError("no bwrap")
    with _CHECK_LOCK:   # gates run side by side: one look at bwrap and one filter file for all of them
        if not FLAGS: FLAGS.update(_flags())
        bpf = _filter()
    a = [bw, "--unshare-user", "--unshare-all", "--new-session", "--die-with-parent", *(["--disable-userns"] if FLAGS["nouserns"] else []), *(["--seccomp", "9"] if bpf else [])]
    for d in SYSTEM:
        if os.path.islink(d): a += ["--symlink", os.readlink(d), d]
        elif os.path.isdir(d): a += ["--ro-bind", d, d]
    size = ["--size", str(64 << 20)] if FLAGS["size"] else []   # these live in memory: a check can't fill it
    a += ["--dev", "/dev", *size, "--tmpfs", "/dev/shm", "--remount-ro", "/dev", "--proc", "/proc", *size, "--tmpfs", "/tmp", *size, "--tmpfs", "/var", "--dir", "/var/tmp", "--tmpfs", str(HOME)]
    for r in READ_ONLY + WRITABLE:
        p, real = str(HOME / r), os.path.realpath(HOME / r)
        a += ["--ro-bind-try", p, p, *(["--ro-bind-try", real, real] if real != p else [])]   # ~/projects on another disk: git and realpath give that path
    for how, ps in (("--ro-bind", read), ("--bind", write)):   # by their real names, so a link in place of one shows nothing else than was asked
        for p in ps: a += [how, os.path.realpath(p), str(p)]
    a += ["--dir", f"{INSIDE}/check", "--remount-ro", str(HOME), "--remount-ro", "/", "--chdir", str(HOME), "--", "bash", "-c", cmd]
    if bpf: a = ["/bin/sh", "-c", 'exec "$@" 9<"$0"', str(bpf), *a]
    return a, {"HOME": str(HOME), "PATH": f"{HOME}/.local/bin:{CORE}:/usr/local/bin:/usr/bin:/bin", "LANG": os.environ.get("LANG", "C.UTF-8"), "TMPDIR": "/tmp", "HIVE_BROKER": f"{INSIDE}/ctl.sock"}

GIT_MAX = 64 << 20   # bytes of one git answer, and of its error text: a command the repo names could print without end

def git(where, *args, env=None, scratch=False, timeout=None, errors=None):
    """`git WHERE ARGS` on a repo agents can write, for a tool that isn't in a box itself: a CompletedProcess with stdout and stderr as text (ERRORS as
    in open()). WHERE is ["-C", dir] or ["--git-dir=..."], a full path. git obeys the repo's own .git/config and attributes: a command named there
    (core.fsmonitor, a filter, a diff or merge driver, a partial clone's uploadpack) runs with whatever rights git has. Switching those off one by one
    misses some, so with the sandbox on git runs in check_argv's box: no network, nothing writable, no logins. There a fetch, a checkout or a commit fails,
    a repo outside the folders agents see can't be read, and the owner's own ~/.gitconfig and global ignore file don't count. SCRATCH: for a command
    that writes objects only it needs (merge-tree --write-tree); they go to the box's /tmp, and git runs there, since a merge driver's temporary files
    land in the current folder. With no bwrap it raises OSError. With the sandbox off, or already in a box, it is plain git. ENV: variables to add
    (goal-to-board G10g)."""
    where, args, extra = [str(x) for x in where], [str(x) for x in args], {k: str(v) for k, v in (env or {}).items()}
    if not on() or boxed_here(): return subprocess.run(["git", *where, *args], env={**os.environ, **extra}, stdin=subprocess.DEVNULL, capture_output=True, text=True, errors=errors, timeout=timeout)
    cmd = 'exec git "$@"'   # the words come after it, so no path or branch name is ever read as shell
    if scratch:
        cmd = (f'o=$(git "${{@:1:{len(where)}}}" rev-parse --path-format=absolute --git-path objects) && mkdir -p /tmp/objects/info && '
               f'printf "%s\\n" "$o" >/tmp/objects/info/alternates && cd /tmp && GIT_OBJECT_DIRECTORY=/tmp/objects {cmd}')
    box, benv = check_argv(cmd)
    # Files with a size limit set outside the box, not pipes: nothing in there can fill this process's memory, or hold it up by keeping a pipe open.
    limit = ["/bin/sh", "-c", f'ulimit -f {GIT_MAX // 512}; ulimit -c 0; exec "$@"', "sh"]   # sh counts in blocks of 512 bytes; prlimit isn't on every machine
    with tempfile.TemporaryFile("w+", errors=errors) as out, tempfile.TemporaryFile("w+", errors="replace") as err:
        r = subprocess.run([*limit, *box, "git", *where, *args], env={**benv, **extra}, stdin=subprocess.DEVNULL, stdout=out, stderr=err, timeout=timeout)
        full = os.fstat(out.fileno()).st_size >= GIT_MAX
        out.seek(0); err.seek(0)
        return subprocess.CompletedProcess(["git", *where, *args], r.returncode or int(full), "" if full else out.read(), err.read(65536))

def boxed_here():
    """This process is in an agent's box or in check_argv's already. A variable alone doesn't count: each box has something in /run/sandbox, which only root could make outside."""
    return os.path.isdir(f"{INSIDE}/check") or (os.environ.get("HIVE_BROKER") == f"{INSIDE}/ctl.sock" and os.path.exists(f"{INSIDE}/ctl.sock"))

NOTE = """

# You are in a sandbox

This install runs agents inside a sandbox. What differs from the above:
- `~` here is the sandbox's own folder. `~/projects` and `~/kb` are the real ones and you can write them; `~/core`, `~/modules`, the board and the run records are read-only. Nothing else of the account is here. So no other logins, no `~/.ssh`, no systemd, no `heavy`, no sudo.
- `hive post` and `hive done` still work: they go through a broker outside, which signs them with your name. So does `hive module add NAME`, for a module in `hive module list`: not for a git URL, and `hive module remove` is the person's.
- When a phone call rings for you, `phone answer`, `phone talk`, `phone listen`, `phone hangup` and `phone transfer` work, on that call only. The other `phone` commands don't.
- Network goes through a proxy (already set in your environment) that reaches the internet but not this machine or its local network. Tools that ignore the proxy settings, and git over ssh, won't connect.
- You can read the sign-in of the login you run on, because Claude Code can't run without it. Never print it or send it anywhere.
- To do something outside (`git push` with the person's keys, a service, an account setting), write a script and run `hive step ask --why "what and why, one line" --script PATH`. Depending on the install's power level, the person or the warden decides, except that money, credentials, opening the machine, anything sent off it with the person's accounts or keys (`git push`, `gh`, publishing, mail, posting), publishing private details, copying the person's files into anything you can write, and deleting repos or history always go to the person. To carry a project's commits out, the one form accepted is `git clone -q --bare --no-local <project> "$TMPDIR/c" && git -C "$TMPDIR/c" push <url> <full commit hash>:refs/heads/<branch>`, since running git in the project itself is refused. It runs once, outside, as the user, with up to 10 minutes. You get a post with the exit code, and its output stays with the person. Write the script to work on its own and to use nothing writable from in here, because it can't be judged otherwise. `hive step status` shows yours.
- A `when:` check on a ladder rung or a `Next:` line is run for you in a sandbox of its own: it reads `~/projects`, `~/kb`, the board and the run records, writes nothing there, and has no network, no `gh` and none of your other files (`$TMPDIR`, dotfiles in `~`). Gate on a file in a project or on a board post, not on a web page.
- Background shells end with your run: if you're restarted, they are gone, so check and start them again.
"""

DOOR_NOTE = """- You are the door and you're in the sandbox too, because you read what agents write. So you can't change `~/core/config.json`, add modules, or sign in: tell the person to use the app for those. Your posts are marked as coming through the door, and a step's approval word in one counts for nothing: the person types it in the app, or runs `hive step approve ID` in their own terminal.
"""

_AA_PROFILE = '# installed by the Hive\nabi <abi/4.0>,\ninclude <tunables/global>\nprofile bwrap /usr/bin/bwrap flags=(attach_disconnected,mediate_deleted) {\n  allow capability,\n  allow file rwlkm /{**,},\n  allow network,\n  allow unix,\n  allow ptrace,\n  allow signal,\n  allow mqueue,\n  allow io_uring,\n  allow userns,\n  allow mount,\n  allow umount,\n  allow pivot_root,\n  allow dbus,\n  allow pix /** -> &bwrap//&unpriv_bwrap,\n}\nprofile unpriv_bwrap flags=(attach_disconnected,mediate_deleted) {\n  allow file rwlkm /{**,},\n  allow network,\n  allow unix,\n  allow ptrace,\n  allow signal,\n  allow mqueue,\n  allow io_uring,\n  allow userns,\n  allow mount,\n  allow umount,\n  allow pivot_root,\n  allow dbus,\n  allow pix /** -> &unpriv_bwrap,\n  audit deny capability,\n}\n'

def _userns_fix():
    try: limited = Path("/proc/sys/kernel/apparmor_restrict_unprivileged_userns").read_text().strip() == "1"
    except OSError: limited = False
    if not limited: return "Ask whoever administers this machine to allow unprivileged user namespaces for bubblewrap, then check again."
    f = STATE / "bwrap.apparmor"
    try: STATE.mkdir(exist_ok=True); f.write_text(_AA_PROFILE)
    except OSError: f = None
    why = ("Ask whoever administers this machine to run this, then check again. It lets bubblewrap make its private space: it re-allows unprivileged user namespaces for bubblewrap, a limit Ubuntu turns on by default, for every user of the machine, and that widens the kernel's attack surface")
    if f: return f"{why}. The profile is in {f}: read it first, then run: sudo install -m 644 {f} /etc/apparmor.d/bwrap && sudo apparmor_parser -r /etc/apparmor.d/bwrap"
    return why + ": printf '" + _AA_PROFILE.replace("\n", "\\n") + "' | sudo tee /etc/apparmor.d/bwrap >/dev/null && sudo apparmor_parser -r /etc/apparmor.d/bwrap"

def check():
    """Does it work here, by trying: {"works", "why", "fix"}, and "slow": True when it only ran out of time (a very busy machine). Under 25 s; what it makes is in a temp folder and goes when it ends."""
    def no(why, fix=""): return {"works": False, "why": why, "fix": fix}
    if not sys.platform.startswith("linux"): return no("The sandbox only runs on Linux so far.")
    if not bwrap(): return no("The sandbox needs a program called bubblewrap, and it isn't installed on this machine.",
                              "Ask whoever administers this machine to install it (on Ubuntu or Debian: sudo apt install bubblewrap), then check again.")
    d = Path(tempfile.mkdtemp(prefix="sandbox-check-"))
    try:
        (d / "home").mkdir(); (d / "sock").mkdir(); (d / "secret").write_text("x")
        probe = ("import os,socket,sys\n"
                 f"for p in {[str(d / 'secret'), str(HOME / '.ssh'), str(account_home() / '.ssh'), str(HOME / '.config/hive/env'), str(STATE / 'web.json')]!r}:\n"
                 "    if os.path.exists(p): sys.exit('it can see '+p)\n"
                 f"try: open({str(CORE / '.sandbox-probe')!r},'w')\n"
                 "except OSError: pass\n"
                 "else: sys.exit('it can write the core')\n"
                 "s=socket.socket(); s.settimeout(2)\n"
                 "try: s.connect(('1.1.1.1',53))\n"
                 "except OSError: pass\n"
                 "else: sys.exit('it reaches the network directly')\n"
                 "try: import ctypes; made=ctypes.CDLL(None).unshare(0x10000000)==0\n"
                 "except (ImportError,OSError): made=False\n"
                 "if made: sys.exit('it can make a user namespace')\n"
                 "open(os.path.expanduser('~/ok'),'w')\n")
        env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin")}
        a, e = wrap([_python(), "-I", "-c", probe], env, "check", d / "home", d / "sock")
        r = subprocess.run(a, env=e, capture_output=True, text=True, timeout=10)
        if r.returncode:
            err = (r.stderr or "").strip()
            (CORE / ".sandbox-probe").unlink(missing_ok=True)
            if "bwrap:" in err or "uid_map" in err or "Operation not permitted" in err:
                return no("This machine doesn't let bubblewrap make its private space (user namespaces are restricted): " + err.splitlines()[-1],
                          _userns_fix())
            return no("The sandbox started but didn't hold: " + (err.splitlines()[-1] if err else f"exit {r.returncode}"))
        if not (d / "home" / "ok").exists(): return no("The sandbox started but its home isn't writable.")
        if shutil.which("claude"):
            a, e = wrap(["claude", "--version"], env, "check", d / "home", d / "sock")
            r = subprocess.run(a, env=e, capture_output=True, text=True, timeout=10)
            if r.returncode: return no("Claude Code doesn't start inside the sandbox: " + ((r.stderr or r.stdout).strip().splitlines() or ["no output"])[-1],
                                       "Install Claude Code with its own installer (curl -fsSL https://claude.ai/install.sh | bash), then check again.")
        return {"works": True, "why": "", "fix": ""}
    except subprocess.TimeoutExpired: return {**no("The sandbox check took too long, so I can't say it works."), "slow": True}
    except OSError as x: return no(f"The sandbox check failed: {x}")
    finally: shutil.rmtree(d, ignore_errors=True)

def call(req, blobs=()):
    """From inside: one request to the broker. A JSON line, then the blobs' bytes; a JSON line back."""
    s = socket.socket(socket.AF_UNIX)
    s.settimeout({"module": 320, "fetch": 420, "order": 320, "buy": 720}.get(req.get("verb"), 120))  # a module's clone takes the broker up to 300 s; a fetch may add one first (400 s)
    try: s.connect(os.environ["HIVE_BROKER"])
    except OSError as x: sys.exit(f"can't reach the broker outside the sandbox: {x}")
    with s, s.makefile("rb") as r:
        s.sendall((json.dumps({**req, "sizes": [len(b) for b in blobs]}) + "\n").encode())
        for b in blobs: s.sendall(b)
        line = r.readline()
    if line: return json.loads(line)
    # The request was whole and the answer never came, so what it asked for may have been done: "it failed" made agents post the same thing twice
    return {"err": "the broker outside the sandbox stopped before it answered, so this may or may not have been done. "
                   + ("Look before you post again: hive read" + (f" --thread {req['thread']}" if req.get("thread") else "") if req.get("verb") == "post" else "Check before you run it again.")}
