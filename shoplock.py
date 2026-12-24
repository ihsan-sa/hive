"""A kept factory sign-in and the scripts that run outside the sandbox: who may say yes to such a script, and never both at once (goal-to-board G10m).

A step (hive step) runs as the owner, so it can reach everything in the account. Once this Hive can sign in to the factory, that includes a
signed-in shop, so no model's yes is enough for a step: each goes to the owner, at every power level. An owner who wants models to go on
allowing scripts picks that in Settings ("scripts": "models"); the app then deletes the kept sign-in first, and there is no factory sign-in after.
broker.py asks owner_only(), the app asks may_sign_in() and cleared(), and both sides hold one lock file: steps share it, a sign-in, a cart run and
the deleting have it alone. Whatever can't be told counts as the careful answer."""
import contextlib, fcntl, json, os, shutil, socket, stat, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cartpack, sandbox

HOME = Path.home()
STATE = HOME / ".hive"
LOCK = STATE / "shop.lock"
RECORD = STATE / "boxed-since-install"   # what a factory sign-in will also need (G10p writes it); goes with the sign-in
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

def may_sign_in(web=False):
    """Why a factory sign-in can't be opened, or "". An install without a settings.json is its maker's own machine and has no steps: as before."""
    if sandbox.settings() is None: return ""
    if web: return "sign in to the factory with its own button, not as a website"
    if not cartpack.on(): return "factory sign-in is off on this Hive"
    if not sandbox.on(): return "factory sign-in needs the sandbox on"
    if models_allow(): return "you let models allow scripts, so this Hive keeps no factory sign-in"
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
def cleared(wait=5.0):
    """Everything a factory sign-in left here is gone, and none can start while the caller writes "scripts": "models". Raises Busy or Refused, with
    the sign-in left as it was unless the sentence says otherwise."""
    try: fd = take(True, wait)
    except OSError as e: raise Refused(f"couldn't check that no script is running outside the sandbox ({e.strerror or e})")
    try:
        for p in PASSWORDS:
            if there(p): raise Refused(f"your factory password is saved in {p}: delete that file first, if you want models to allow scripts")
        for p in PROFILES:
            if p.is_symlink(): raise Refused(f"{p} is a link, so I left it: delete what it leads to first")
            if _in_use(p): raise Refused(f"a browser has the kept sign-in open: close it first. If none is open, delete {p / 'SingletonLock'}")
        try:
            RECORD.unlink(missing_ok=True)
            for p in COOKIES: p.unlink(missing_ok=True)
            for p in PROFILES:
                if there(p): shutil.rmtree(p)
        except OSError as e: raise Refused(f"couldn't delete all of the kept sign-in ({e.strerror or e}), so scripts stay yours to allow")
        yield
    finally: os.close(fd)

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
