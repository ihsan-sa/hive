"""A kept factory sign-in and the scripts that run outside the sandbox: who may say yes to such a script, and never both at once (goal-to-board G10m).

A step (hive step) runs as the owner, so it can reach everything in the account. Once this Hive can sign in to the factory, that includes a
signed-in shop, so no model's yes is enough for a step: each goes to the owner, at every power level. An owner who wants models to go on
allowing scripts picks that in Settings ("scripts": "models"); the app then deletes the kept sign-in first, and there is no factory sign-in after.
broker.py asks owner_only(), the app asks may_sign_in() and cleared(), and both sides hold one lock file: steps share it, a sign-in, a cart run and
the deleting have it alone. Whatever can't be told counts as the careful answer.

A factory sign-in also needs RECORD, "boxed since install" (G10p). The installer writes it on a new Hive, out of every box's reach. It goes before the
first agent runs without the sandbox (go_bare) and before the first script a model allowed runs (broker.py), and nothing writes it again: either could
have left something in the account that waits for a sign-in. No record, for whatever reason, counts as having run bare.
CLEAR, written with it, says that going bare still has things to delete first. Only that deleting removes it, so a Hive whose record went earlier, for a
script a model allowed, still clears up."""
import contextlib, fcntl, json, os, secrets, shutil, socket, stat, sys, time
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
CONFS = tuple(dict.fromkeys((HOME / ".config/hive", HOME / ".config/hive")))
PROFILES = tuple(c / "jlc-profile" for c in CONFS) + tuple(HOME / ".cache/web-signed" / b for b in BASES)
COOKIES = tuple(c / "secrets/jlcpcb-cookies" for c in CONFS)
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
    if sandbox.bare(): return "factory sign-in needs the sandbox on"
    if models_allow(): return "you let models allow scripts, so this Hive keeps no factory sign-in"
    if not recorded(): return ("factory sign-in needs a Hive whose agents have been in the sandbox since it was installed, with every script allowed by you. "
                               "This one ran without that at some point, or is older than this rule: only a new install can sign in")
    return ""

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

def _in_use(profile):
    """A Chrome is running on PROFILE: its SingletonLock names the machine and the process."""
    try: host, _, pid = os.readlink(profile / "SingletonLock").rpartition("-")
    except OSError: return False
    if host != socket.gethostname() or not pid.isdigit(): return True
    try: os.kill(int(pid), 0)
    except ProcessLookupError: return False
    except OSError: return True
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
        for p in PROFILES + ((cartpack.CARTS,) if bare else ()):
            if _link(p): raise Refused(f"{p} is a link, so I left it: delete what it leads to first")
            if _in_use(p): raise Refused(f"a browser has the kept sign-in open: close it first. If none is open, delete {p / 'SingletonLock'}")
        if bare: _web()   # one that can't be read is said before anything is deleted
        did = {"was": None, "now": None}
        try:
            for p in COOKIES: p.unlink(missing_ok=True)
            for p in PROFILES + ((cartpack.CARTS,) if bare else ()):
                if there(p): shutil.rmtree(p)
            if bare: did["was"], did["now"] = _new_secret()
            RECORD.unlink(missing_ok=True)
        except OSError as e:
            raise Refused(f"couldn't delete all of the kept sign-in ({e.strerror or e}), so " + ("nothing runs without the sandbox yet" if bare else "scripts stay yours to allow"))
        yield did
        if bare:
            try: CLEAR.unlink(missing_ok=True)
            except OSError as e: raise Refused(f"couldn't note that the kept sign-in is gone ({e.strerror or e}), so nothing runs without the sandbox yet")
    finally: os.close(fd)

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
    of its own, inside systemd-run and not around it: Node doesn't pass the lock to what it starts, and the unit's end ends that too."""
    why = may_sign_in(web)
    if not why:
        try: fd = take(True, 3.0)
        except Busy: why = "a script is running outside the sandbox, or another sign-in is open: try again in a few minutes"
        except OSError as e: why = f"couldn't check that no script is running outside the sandbox ({e.strerror or e})"
        else:
            why = may_sign_in(web)   # again, now that nothing can change it
            if not why:
                os.set_inheritable(fd, True)
                try: os.execvp(cmd[0], cmd)
                except OSError as e: why = f"can't start the browser: {e.strerror or e}"
    print(json.dumps({"t": "error", "why": why}), flush=True)   # the line the app's sign-in window reads (dash.py ShopSignin.read)
    return 1

if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) < 3 or a[0] != "signin" or "--" not in a[1:3] or a[-1] == "--": sys.exit("shoplock.py signin [--web] -- COMMAND ...")
    i = a.index("--"); sys.exit(signin(a[i + 1:], web="--web" in a[1:i]))
