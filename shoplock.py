"""A kept factory sign-in and the scripts that run outside the sandbox: who may say yes to such a script, and never both at once (goal-to-board G10m).

A step (hive step) runs as the owner, so it can reach everything in the account. Once this Hive can sign in to the factory, that includes a
signed-in shop, so no model's yes is enough for a step: each goes to the owner, at every power level. An owner who wants models to go on
allowing scripts picks that in Settings ("scripts": "models"); the app then deletes the kept sign-in first, and there is no factory sign-in after.
broker.py asks owner_only(), the app asks may_sign_in(), cleared() and, for the owner signing out, sign_out(), and both sides hold one lock file: steps share it, a sign-in, a cart run and
the deleting have it alone. Whatever can't be told counts as the careful answer.

A factory sign-in also needs RECORD, "boxed since install" (G10p). The installer writes it on a new Hive, out of every box's reach. It goes before the
first agent runs without the sandbox (go_bare) and before the first script a model allowed runs (broker.py), and nothing writes it again: either could
have left something in the account that waits for a sign-in. No record, for whatever reason, counts as having run bare.
CLEAR, written with it, says that going bare still has things to delete first. Only that deleting removes it, so a Hive whose record went earlier, for a
script a model allowed, still clears up."""
import contextlib, fcntl, json, os, secrets, shutil, signal, socket, stat, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cartpack, sandbox

HOME = Path.home()
STATE = HOME / ".hive"
LOCK = STATE / "shop.lock"
RECORD, CLEAR = STATE / "boxed-since-install", sandbox.CLEAR
WEB = STATE / "web.json"
# One company's sites. Whether each takes the factory's account isn't checked for all of them, so a sign-in to any counts as one to the factory.
BASES = ("jlcpcb.com", "jlc.com", "lcsc.com", "easyeda.com", "jlc3dp.com", "jlccnc.com", "jlcmc.com", "oshwlab.com", "szlcsc.com")
CONFS = (HOME / ".config/hive", HOME / ".config" / ("h" "2"))      # the second is the folder an older Hive left, and jlc-cart uses it when it is the only one: in two parts, so a release's renaming leaves it
PROFILES = tuple(c / "jlc-profile" for c in CONFS) + tuple(HOME / ".cache/web-signed" / b for b in BASES)
COOKIES = tuple(c / "secrets/jlcpcb-cookies" for c in CONFS)
CACHES = tuple(HOME / ".cache" / c.name / "jlc-profile" for c in CONFS)      # pages Chrome kept outside a profile in ~/.config before cart_guard.mjs moved them inside: deleted, but no sign-in
RUN, STOP = STATE / "shop.run", STATE / "shop.stop"        # who holds the lock for the factory's site, and the word to it to stop (sign_out)
PASSWORDS = tuple(c / "secrets/jlcpcb" for c in CONFS)     # the owner typed it in a file themself: it counts, and only they delete it

class Busy(Exception): pass
class Refused(Exception): pass

def there(p):
    """False only when it is certain that nothing is at P."""
    try: os.lstat(p); return True
    except (FileNotFoundError, NotADirectoryError): return False
    except OSError: return True

def held(): return any(there(p) for p in PROFILES + COOKIES + PASSWORDS)

def models_allow():
    """The owner's own choice in Settings that models go on allowing scripts, which rules out a factory sign-in."""
    return (sandbox.settings() or {}).get("scripts") == "models"

def _switched_on():
    """cart-fill is on, or config.json can't be read to tell."""
    try: return cartpack.on() or not isinstance(json.loads((cartpack.CORE / "config.json").read_text()), dict)
    except FileNotFoundError: return False
    except (OSError, ValueError): return True

def owner_only():
    """Why every step is the owner's to decide here, or "" when the power level decides."""
    if held(): return "a factory sign-in is kept on this machine"
    if _switched_on() and not models_allow(): return "this Hive can sign in to the factory"
    return ""

def makers():
    """Its maker's own machine: set up by hand, so no settings.json, no install marker and no record. It has no steps."""
    return sandbox.settings() is None and not there(RECORD) and not there(CLEAR) and not there(HOME / ".hive-installed")

def recorded():
    """Both files: without CLEAR a sign-in kept now would still be there when agents run bare."""
    try: return all(stat.S_ISREG(os.lstat(p).st_mode) for p in (RECORD, CLEAR))
    except OSError: return False

def may_sign_in(web=False):
    """Why a factory sign-in can't be opened, or "". On its maker's own machine: as before."""
    if makers(): return ""
    if web: return "sign in to the factory with its own button, not as a website"
    if not cartpack.on(): return "factory sign-in is off on this Hive"
    if sandbox.bare() and recorded(): return "factory sign-in needs the sandbox on"      # once RECORD is gone, turning it back on doesn't help: the last reason says so
    if models_allow(): return "you let models allow scripts, so this Hive keeps no factory sign-in"
    if not recorded(): return ("this Hive can't fill the factory's cart for you. That only works on a Hive whose agents have always run in the sandbox, and where you approved every script yourself. "
                               "This one hasn't always worked that way, or it's too old to know, and that can't be changed here. You can still order by hand: the order's card on the Orders page "
                               "has the files and says what to do at the shop. To get carts filled, install a second Hive next to this one. This one stays as it is. "    # the page links the guide under "install a second Hive" (dash ui/shop_signin.js newHive)
                               "The new one starts without your projects and chats, and you sign in to Claude there again")
    import agentlogin
    return agentlogin.why()   # a Claude the owner starts must not run what an agent left in its folder

def app_signs_in():
    """This app can sign its owner in to the factory: its tool is here and nothing rules a sign-in out. The tool alone says nothing, since a release
    carries it with cart-fill off. Whoever sends the owner to that button asks this first."""
    return (HOME / "modules/dash/tools/shop_signin.mjs").is_file() and not may_sign_in()

def card_fills():
    """An order card's own button can take its owner to a filled cart: they are signed in, or can be from the card, which names each step still theirs (the agents'
    own login folder, the module, Chrome, the sign-in). So an agent hands over the files without waiting for a sign-in that only starts on the card."""
    if makers() or not (HOME / "modules/dash/tools/shop_signin.mjs").is_file(): return False
    no = may_sign_in()
    if not no: return True
    import agentlogin
    return no == agentlogin.why()

# ---- the lock
def take(alone, wait=0.0):
    """The lock, as an open file: closing it gives the lock back. ALONE: nobody else has it; otherwise steps share it. Raises Busy after WAIT seconds."""
    STATE.mkdir(mode=0o700, exist_ok=True); end = time.monotonic() + wait
    while True:
        fd = os.open(LOCK, os.O_RDWR | os.O_CREAT | os.O_CLOEXEC | os.O_NOFOLLOW, 0o600)
        try:
            fcntl.flock(fd, (fcntl.LOCK_EX if alone else fcntl.LOCK_SH) | fcntl.LOCK_NB)
            a, b = os.fstat(fd), os.stat(LOCK, follow_symlinks=False)
            if (a.st_dev, a.st_ino) == (b.st_dev, b.st_ino): return fd   # else the file was made again while we waited: a lock on the old one is no lock
        except (BlockingIOError, FileNotFoundError): pass
        except BaseException: os.close(fd); raise
        os.close(fd)
        if time.monotonic() >= end: raise Busy
        time.sleep(0.2)

# ---- who holds it: a cart run or a sign-in says so in RUN, so that sign_out() can stop that one and nothing else
def _id(pid):
    """[PID, when it started], or None: the number alone may be another program's by the time somebody reads it."""
    try: return [pid, Path(f"/proc/{pid}/stat").read_text().rpartition(")")[2].split()[19]]
    except (OSError, IndexError): return None

def _write(p, text):
    t = p.with_name(f"{p.name}.{os.getpid()}.{secrets.token_hex(4)}")
    try:
        with os.fdopen(os.open(t, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as f: f.write(text)
        t.replace(p)
    except BaseException: t.unlink(missing_ok=True); raise

def note(token, runner=None, browser=None):
    """The caller has the lock alone. TOKEN names this run, RUNNER is the process that will hear stop_asked(), BROWSER one that only a kill stops."""
    _write(RUN, json.dumps({"token": token, "runner": _id(runner) if runner else None, "browser": _id(browser) if browser else None}))

def stop_asked(token):
    try: return STOP.read_text() == token
    except (OSError, ValueError): return False

def _holds(who):
    """WHO, as _id() wrote it, still runs and has the lock file open."""
    if not (isinstance(who, list) and len(who) == 2 and type(who[0]) is int and who[0] > 1 and _id(who[0]) == who): return False
    try:
        a = os.stat(LOCK, follow_symlinks=False)
        for f in os.scandir(f"/proc/{who[0]}/fd"):
            try: b = os.stat(f.path)
            except OSError: continue
            if (a.st_dev, a.st_ino) == (b.st_dev, b.st_ino): return True
    except OSError: pass
    return False

def _stop():
    """Tell the cart run or sign-in that has the lock to end, and end its browser. False when neither has it."""
    try: r = json.loads(RUN.read_text())
    except (OSError, ValueError): return False
    if not isinstance(r, dict) or not isinstance(r.get("token"), str): return False
    hit = False; full = None
    if _holds(r.get("runner")):
        hit = True
        try:
            if not stop_asked(r["token"]): _write(STOP, r["token"])      # first, so the runner knows why its browser is gone
        except OSError as e: full = e       # a full disk: without a browser to end there is no way to tell it
    if _holds(r.get("browser")):
        hit = True; pid = r["browser"][0]
        try: os.killpg(pid, signal.SIGKILL) if os.getpgid(pid) == pid else os.kill(pid, signal.SIGKILL)     # its Chrome is in the same group
        except ProcessLookupError: pass
    elif full: raise full
    return hit

def _in_use(profile):
    """A Chrome is running on PROFILE: its SingletonLock names the machine and the process."""
    try: host, _, pid = os.readlink(profile / "SingletonLock").rpartition("-")
    except OSError: return False
    if host != socket.gethostname() or not pid.isdigit(): return True
    try: os.kill(int(pid), 0)
    except ProcessLookupError: return False
    except OSError: pass       # another account's
    try: return os.fsencode(profile) in Path(f"/proc/{int(pid)}/cmdline").read_bytes()   # else the number is another program's by now
    except OSError: return True

@contextlib.contextmanager
def cleared(wait=5.0, bare=False, due=lambda: True):
    """Everything a factory sign-in left here is gone, and none can start while the caller writes "scripts": "models", or with BARE "sandbox": "bare".
    BARE also deletes the packed orders and gives the app a new session secret, so every browser signs in again. CLEAR goes last, after the caller's
    own write has worked: until then a second try does all of it. DUE is asked once the lock is ours: no means there is nothing to do any more, and
    yields None. Else yields {"was", "now"}, the app's session secrets (None: not changed). Raises Busy or Refused, with the sign-in left as it was
    unless the sentence says otherwise."""
    then = "if you want to run without the sandbox" if bare else "if you want models to allow scripts"
    try: fd = take(True, wait)
    except OSError as e: raise Refused(f"couldn't check that no script is running outside the sandbox ({e.strerror or e})")
    try:
        if not due(): yield None; return
        for p in PASSWORDS:
            if there(p): raise Refused(f"your factory password is saved in {p}: delete that file first, {then}")
        runs = [] if bare else [q for d in _carts() for q in (d, d / "run")]      # the page pictures of the cart runs: address and prices
        for p in (*PROFILES, *CACHES, cartpack.CARTS, *runs):
            if _link(p): raise Refused(f"{p} is a link, so I left it: delete what it leads to first")
            if _in_use(p): raise Refused(f"a browser has the kept sign-in open: close it first. If none is open, delete {p / 'SingletonLock'}")
        if bare: _web()   # one that can't be read is said before anything is deleted
        did = {"was": None, "now": None}
        try:
            for p in COOKIES: p.unlink(missing_ok=True)
            for p in PROFILES + CACHES + ((cartpack.CARTS,) if bare else tuple(runs[1::2])):
                if there(p): shutil.rmtree(p)
            RECORD.unlink(missing_ok=True)
            if bare: did["was"], did["now"] = _new_secret()   # last: a try that stops here or before has signed no browser out, and the starter tries again every few seconds
        except OSError as e:
            raise Refused(f"couldn't delete all of the kept sign-in ({e.strerror or e}), so " + ("nothing runs without the sandbox yet. Your browsers are still signed in to the app" if bare else "scripts stay yours to allow"))
        yield did
        if bare:
            try: CLEAR.unlink(missing_ok=True)
            except OSError as e: raise Refused(f"couldn't note that the kept sign-in is gone ({e.strerror or e}), so nothing runs without the sandbox yet: delete {CLEAR} yourself" + (". Every browser is signed out of the app: after that, run hive open to get back in" if did["now"] else ""))
    finally: os.close(fd)

def sign_out(wait=45.0):
    """The owner signs this Hive out of the factory (G10ak): a cart run or a sign-in that is open is stopped, then the kept sign-in and the page pictures of the
    cart runs are deleted. RECORD, the settings and the app's session stay, so the owner can sign in again. Works with cart-fill off too.
    Returns {"was": there was a sign-in, "stopped": something was stopped, "password": a file with the owner's own password, which only they delete, or None}.
    Raises Busy when a script runs outside the sandbox or what was stopped doesn't end, Refused with the sentence for the owner."""
    def links():
        for p in PROFILES + CACHES + COOKIES + (cartpack.CARTS,):
            if _link(p): raise Refused(f"{p} is a link, so I left it: delete what it leads to first")
    links(); end = time.monotonic() + wait; quiet = time.monotonic() + min(wait, 5.0); stopped = False
    while True:
        try: fd = take(True); break
        except Busy: pass
        except OSError as e: raise Refused(f"couldn't check that nothing is using the sign-in ({e.strerror or e})")
        try: hit = _stop()
        except OSError as e: raise Refused(f"couldn't stop what is using the sign-in ({e.strerror or e})")
        now = time.monotonic()
        if hit: stopped = True; quiet = now + 5.0
        if now >= min(end, quiet): raise Busy
        time.sleep(0.1)
    try:
        for p in (RUN, STOP): p.unlink(missing_ok=True)
        links(); end = time.monotonic() + 5
        for p in PROFILES:
            while _in_use(p):      # a Chrome that was just killed takes a moment
                if time.monotonic() >= end: raise Refused(f"a browser has the kept sign-in open: close it first. If none is open, delete {p / 'SingletonLock'}")
                time.sleep(0.1)
        was, bad = any(map(there, PROFILES + COOKIES)), []
        failed = lambda f, p, e: bad.append((p, e[1]))      # and goes on with the rest
        for p in COOKIES:
            try: p.unlink(missing_ok=True)
            except OSError as e: bad.append((p, e))
        for p in PROFILES + CACHES:
            if there(p): shutil.rmtree(p, onerror=failed)
        for d in _carts():
            if _link(d): bad.append((d, "it is a link")); continue
            try: _cut_off(d)
            except OSError as e: bad.append((d / "run.json", e))
            if _link(d / "run"): bad.append((d / "run", "it is a link"))
            elif there(d / "run"): shutil.rmtree(d / "run", onerror=failed)
        if bad: raise Refused(f"couldn't delete or change all of it: {bad[0][0]} ({getattr(bad[0][1], 'strerror', None) or bad[0][1]})")
        return {"was": was, "stopped": stopped, "password": next((str(p) for p in PASSWORDS if there(p)), None)}
    except OSError as e: raise Refused(f"couldn't delete the kept sign-in ({e.strerror or e})")
    finally: os.close(fd)

def _carts():
    try: return sorted(d for d in cartpack.CARTS.iterdir() if d.is_dir())
    except FileNotFoundError: return []

def _cut_off(d):
    """The lock is ours, so no cart run is on: a run.json that says "running" is one that never got to write its end. "maybe" stays."""
    try: r = json.loads((d / "run.json").read_text())
    except (OSError, ValueError): return
    if isinstance(r, dict) and r.get("state") == "running": _write(d / "run.json", json.dumps({**r, "state": "failed", "code": "stopped"}) + "\n")

def _link(p):
    """P is a link. Path.is_symlink() raises on a folder we may not read (before Python 3.14); there, deleting says why it can't."""
    try: return stat.S_ISLNK(os.lstat(p).st_mode)
    except OSError: return False

@contextlib.contextmanager
def web_lock():
    """For whoever writes web.json: read its secret and write it back with this held, or a session secret replaced meanwhile comes back."""
    fd = os.open(WEB.with_name("web.lock"), os.O_RDWR | os.O_CREAT | os.O_CLOEXEC | os.O_NOFOLLOW, 0o600)
    try: fcntl.flock(fd, fcntl.LOCK_EX); yield
    finally: os.close(fd)

def _web():
    """web.json, or None when there is none. One that can't be read is the owner's to mend first: with its old secret in it, the old sessions would open the app again."""
    try: web = json.loads(WEB.read_text())
    except FileNotFoundError: return None
    except OSError as e: raise Refused(f"{WEB} can't be read ({e.strerror or e}): fix it first")
    except ValueError: web = None
    if not isinstance(web, dict): raise Refused(f"{WEB} can't be read: fix or delete it first")
    return web

def _new_secret():
    """Every session of the app ends. Returns the secret that was and the one that is now; (None, None) with no web.json, which opens nothing."""
    with web_lock():
        web = _web()
        if web is None: return None, None
        was, web["secret"] = web.get("secret"), secrets.token_urlsafe(32); t = WEB.with_name(f".web.json.{os.getpid()}.{secrets.token_hex(4)}")
        try:
            with os.fdopen(os.open(t, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as f: f.write(json.dumps(web, indent=1) + "\n")
            t.replace(WEB)
        except BaseException: t.unlink(missing_ok=True); raise
        return was, web["secret"]

def go_bare(wait=0.0):
    """Before anything runs without the sandbox. True when this call cleared up, False when there was nothing to do: the sandbox is chosen, or it was
    done before. Until it has worked sandbox.on() stays True. Raises Busy or Refused."""
    due = lambda: sandbox.bare() and there(CLEAR)
    if not due(): return False
    with cleared(wait, bare=True, due=due) as did: pass
    return did is not None

def signin(cmd, web=False):
    """Become CMD, a sign-in or a cart run, with the lock held for as long as it lives. Run it in a unit
    of its own, inside systemd-run and not around it: Node doesn't pass the lock to what it starts, and the unit's end ends that too.
    SHOP_CHROME names the Chrome to start, counted again here; without it CMD starts the machine's own."""
    why = may_sign_in(web)
    if not why:
        try: fd = take(True, 3.0)
        except Busy: why = "a script is running outside the sandbox, or another sign-in is open: try again in a few minutes"
        except OSError as e: why = f"couldn't check that no script is running outside the sandbox ({e.strerror or e})"
        else:
            why = may_sign_in(web)   # again, now that nothing can change it
            if not why:
                import shopchrome       # here, not above: it imports this file
                try: own = shopchrome.use()
                except shopchrome.Bad: why = "the Chrome this Hive fetched isn't the one it should be, so it won't start: fetch it again"
            if not why:
                os.environ.pop("SHOP_CHROME", None)
                if own: os.environ["SHOP_CHROME"] = own
                os.set_inheritable(fd, True)
                try: note(secrets.token_hex(8), browser=os.getpid())      # CMD keeps this process's number
                except OSError: pass       # a full disk: sign_out() says busy until this ends
                try: os.execvp(cmd[0], cmd)
                except OSError as e: why = f"can't start the browser: {e.strerror or e}"
    print(json.dumps({"t": "error", "why": why}), flush=True)   # the line the app's sign-in window reads (dash.py ShopSignin.read)
    return 1

if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) < 3 or a[0] != "signin" or "--" not in a[1:3] or a[-1] == "--": sys.exit("shoplock.py signin [--web] -- COMMAND ...")
    i = a.index("--"); sys.exit(signin(a[i + 1:], web="--web" in a[1:i]))
