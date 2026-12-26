"""First thing inside the sandbox: relay the proxy port to the broker's socket, run the command, and when it ends end the rest.
bwrap's init waits for all its children, so anything left behind would hold the sandbox open: nothing is, a run's shells end with it.
Run with python3 -I, so nothing writable from inside gets imported.

Also the clean login folder (--login REAL NEW, and sandbox.py's outside()): what a Claude run needs to be signed in, and nothing else of a folder every
agent can write in."""
import ctypes, hashlib, json, os, re, signal, socket, stat, sys, threading, time

TOKEN, WORD = re.compile(r"[\x21-\x7e]{1,8192}"), re.compile(r"[A-Za-z0-9_:.-]{1,80}")

def read_json(d, name, cap=32 << 20):
    """The object in d/name, or {}. An agent may have put anything there: a link isn't followed, and a pipe isn't waited on."""
    try:
        with open(os.open(os.path.join(d, name), os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC), "rb") as f:
            raw = f.read(cap + 1) if stat.S_ISREG(os.fstat(f.fileno()).st_mode) else b""
        v = json.loads(raw) if len(raw) <= cap else None
    except (OSError, ValueError, RecursionError): return {}
    return v if isinstance(v, dict) else {}

def put(d, name, value):
    """Write d/name whole, for this account only. The new file is made under a name nobody has, so a link in its place is replaced and never followed."""
    t = os.path.join(d, f".{name}.{os.urandom(8).hex()}")
    try:
        with open(os.open(t, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600), "w") as f: json.dump(value, f)
        os.replace(t, os.path.join(d, name))
    except BaseException:
        try: os.unlink(t)
        except OSError: pass
        raise

def _oauth(d):
    o = read_json(d, ".credentials.json", 1 << 20).get("claudeAiOauth"); return o if isinstance(o, dict) else {}

def _when(o):
    t = o.get("expiresAt"); return t if isinstance(t, (int, float)) and not isinstance(t, bool) and 0 < t < 1e15 else None

def sign_in(d):
    """The sign-in in login folder d as a copy may have it, or None. Known fields of a known shape only, and never the refresh token: renewing with it
    ends the old one, so a copy that did it would sign the login itself out."""
    o = _oauth(d); word = lambda v, r=WORD: isinstance(v, str) and r.fullmatch(v)
    sc = [x for x in o["scopes"] if word(x)][:40] if isinstance(o.get("scopes"), list) else []
    if not word(o.get("accessToken"), TOKEN) or "user:inference" not in sc: return None   # without that scope Claude Code runs on something else
    return {"accessToken": o["accessToken"], "expiresAt": _when(o), "scopes": sc,
            **{k: o[k] for k in ("subscriptionType", "rateLimitTier") if word(o.get(k))}}

def due(d, left=290):
    """Is it time to renew d's sign-in? Claude Code does it itself once under 5 minutes are left; before that, asking it changes nothing."""
    o = _oauth(d); t = _when(o); return bool(t and isinstance(o.get("refreshToken"), str) and o["refreshToken"] and t / 1000 - time.time() < left)

# Claude Code runs the hooks a company sets for its accounts (server-managed settings), without asking when it's run with -p. So a sign-in an agent put in
# the folder, from a company account of its own, would bring hooks along. Only a sign-in of the account the login was set up with is ever copied.
AGAIN = 15   # seconds before whose a sign-in is gets asked again, when it couldn't be told
PERSONAL = ("max", "pro")   # on these Claude Code asks for no company settings, whoever's token it is. On any other word, or none, it does

def year_ok(state, d, boxed):
    """Whether the one-year sign-in (`hive login signin NAME --year`) takes login dir d, so an owner is only told of it where it works: a Pro or Max
    plan, and in a sandbox not one set up on a company or API account. The same rule as the command's own (hive login_year)."""
    o = read_json(str(d), ".credentials.json").get("claudeAiOauth")
    return isinstance(o, dict) and o.get("subscriptionType") in PERSONAL and not (boxed and read_json(str(state), "login-accounts.json").get(str(d)) not in (None, "", "personal"))

def year_words(d, name, here=False):
    """The sentence that offers login dir d the one-year sign-in, in a post or (here) in a terminal. A login already on one has a token and no refreshToken;
    a usual sign-in Claude refused to renew keeps both, empty."""
    import shlex
    o = _oauth(str(d))
    held = bool(o.get("accessToken")) and not o.get("refreshToken")
    how = "" if here else ", type this in a terminal as the Hive's account"
    return f"For a {'new one-year sign-in' if held else 'sign-in that lasts a year'}{how}: `hive login signin {shlex.quote(name)} --year`."

def org_of(token, sock=None, host="api.anthropic.com"):
    """The id of the organization this token signs in to, asked of Anthropic; None if that can't be told now. sock: the broker's, from inside a box."""
    import http.client, ssl
    try:
        c = http.client.HTTPSConnection(host, timeout=10)
        if sock:
            s = socket.socket(socket.AF_UNIX); s.settimeout(10); s.connect(sock); s.sendall(f"CONNECT {host}:443 HTTP/1.1\r\nHost: {host}:443\r\n\r\n".encode()); head = b""
            while not head.endswith(b"\r\n\r\n"):
                if not (x := s.recv(1)) or len(head) > 8192: return None
                head += x
            if head.split()[1:2] != [b"200"]: return None
            c.sock = ssl.create_default_context().wrap_socket(s, server_hostname=host)
        elif (p := re.fullmatch(r"(?:http://)?([\w.-]+):(\d+)/?", os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy") or "")):
            c = http.client.HTTPSConnection(p[1], int(p[2]), timeout=10); c.set_tunnel(host, 443)
        c.request("GET", "/api/oauth/profile", headers={"Authorization": f"Bearer {token}", "anthropic-beta": "oauth-2025-04-20"})
        r = c.getresponse(); v = json.loads(r.read(1 << 20)) if r.status == 200 else {}; c.close()
        o = v["organization"]["uuid"]; return o if isinstance(o, str) and re.fullmatch(r"[0-9A-Za-z-]{8,64}", o) else None
    except Exception: return None

def whose(d, org=None):
    """(account, sign-in, key): whose sign-in login folder d holds, with the one thing Claude Code would run on, read once so that what was checked is what's
    copied. The account is "personal", "org:ID" or "key:HASH", "" with nothing there, None when it can't be told now."""
    now = sign_in(d)
    if now:
        if now.get("subscriptionType") in PERSONAL: return "personal", now, None
        o = (org or org_of)(now["accessToken"]); return (f"org:{o}" if o else None), now, None
    key = read_json(d, ".claude.json").get("primaryApiKey")   # a Console sign-in keeps its key there
    if isinstance(key, str) and re.fullmatch(r"sk-ant-[\w-]{1,400}", key, re.A): return "key:" + hashlib.sha256(key.encode()).hexdigest(), None, key
    return "", None, None

def clean_login(real, new, pin, was=None, org=None):
    """Fill login folder `new`, or bring its sign-in up to date (was: what this gave last time), if it's account `pin`'s. Returns (the sign-in it has now, {} for
    none; whether to look again: whose it is couldn't be told)."""
    who, now, key = whose(real, org); mine = bool(who) and who == pin
    if was is None: put(new, ".claude.json", {"hasCompletedOnboarding": True, **({"primaryApiKey": key} if mine and key else {})})
    if mine and now and now != was: put(new, ".credentials.json", {"claudeAiOauth": now})
    return (now if mine and now else was or {}), who is None

def keep_login(real, new, pin, was, renew, stop=None, org=None):
    """While the run lives: hand it each renewed sign-in (Claude Code reads the file again when its token is refused), and have it renewed in time."""
    stop, seen, asked, wait = stop or threading.Event(), None, time.monotonic(), 0
    while not stop.wait(0.5):
        try:
            try: st = os.lstat(os.path.join(real, ".credentials.json")); sig = (st.st_ino, st.st_mtime_ns, st.st_size)
            except OSError: sig = None
            if sig != seen and time.monotonic() >= wait:
                was, again = clean_login(real, new, pin, was, org)
                if again: wait = time.monotonic() + AGAIN
                else: seen = sig
            if time.monotonic() - asked > 60:
                asked = time.monotonic()
                if due(real): renew()
        except Exception: pass   # the run keeps the sign-in it has, and the next look is half a second away

def take_login(new, real):
    """Move a sign-in just made in clean folder `new` into login folder `real`, as `claude auth login` there would have."""
    cred, got = read_json(new, ".credentials.json"), read_json(new, ".claude.json")
    if not cred.get("claudeAiOauth") and not got.get("primaryApiKey"): return False
    old = {k: v for k, v in read_json(real, ".credentials.json").items() if k != "claudeAiOauth"}
    if cred or old: put(real, ".credentials.json", {**old, **cred})
    else:
        try: os.unlink(os.path.join(real, ".credentials.json"))
        except FileNotFoundError: pass
    mine = ("oauthAccount", "primaryApiKey", "customApiKeyResponses")
    put(real, ".claude.json", {**{k: v for k, v in read_json(real, ".claude.json").items() if k not in mine}, **{k: got[k] for k in mine if k in got}, "hasCompletedOnboarding": True})
    return True

def ask_renew(sock, real):
    """From inside: have the broker renew this login's sign-in, and wait for it: up to 90 s for a steady network, more if the machine sleeps, then 45 for Claude Code (sandbox.renew)."""
    try:
        with socket.socket(socket.AF_UNIX) as s:
            s.settimeout(290); s.connect(sock); s.sendall(json.dumps({"verb": "renew", "login": real}).encode() + b"\n"); s.recv(4096)
    except OSError: pass

def pump(a, b):
    try:
        while (d := a.recv(65536)): b.sendall(d)
    except OSError: pass
    try: b.shutdown(socket.SHUT_WR)
    except OSError: pass

def serve(c, path):
    u = socket.socket(socket.AF_UNIX)
    try: u.connect(path)
    except OSError: c.close(); return
    t = threading.Thread(target=pump, args=(u, c), daemon=True); t.start()
    pump(c, u); t.join(); u.close(); c.close()

def relay(ln, path):
    while True:
        c, _ = ln.accept()
        threading.Thread(target=serve, args=(c, path), daemon=True).start()

def in_box():
    """Is bwrap this pid namespace's first process? Started without a sandbox (a test's stand-in for bwrap did it), the kill at the end of main() would hit
    every process of this account, its systemd too. When in doubt, no: at worst a leftover holds the sandbox open."""
    try:
        with open("/proc/1/comm") as f: return f.read().strip() == "bwrap"
    except OSError: return False

def main():
    args, login = sys.argv[1:], None
    if args[0] == "--login": login, args = args[1:4], args[4:]
    path, port, argv = args[0], int(args[1]), args[3:]
    ln = socket.socket(); ln.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    ln.bind(("127.0.0.1", port)); ln.listen(64)
    if login:
        real, new, pin = login; org = lambda t: org_of(t, path); renew = lambda: ask_renew(os.path.join(os.path.dirname(path), "ctl.sock"), new)   # it has the real one's path
        if due(real): renew()
        was, _ = clean_login(real, new, pin, org=org)
    kid = os.fork()
    if kid == 0:
        try: os.execvp(argv[0], argv)  # the listener is close-on-exec
        except OSError as x:
            print(f"sandbox: can't start {argv[0]}: {x}", file=sys.stderr); os._exit(127)
    for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(sig, lambda n, _: os.kill(kid, n))
    null = os.open(os.devnull, os.O_RDWR)
    for fd in (0, 1, 2): os.dup2(null, fd)  # a held stdout would keep whoever reads the command's output waiting
    ctypes.CDLL(None).prctl(15, b"sandbox-fwd")
    threading.Thread(target=relay, args=(ln, path), daemon=True).start()
    if login: threading.Thread(target=keep_login, args=(real, new, pin, was, renew, None, org), daemon=True).start()
    while True:
        try: _, st = os.waitpid(kid, 0); break
        except InterruptedError: pass
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    if in_box():
        try: os.kill(-1, signal.SIGKILL)  # everything else in this pid namespace; not this process, not init
        except OSError: pass
    os._exit(os.waitstatus_to_exitcode(st) & 255 if os.waitstatus_to_exitcode(st) >= 0 else 128 - os.waitstatus_to_exitcode(st))

if __name__ == "__main__": main()
