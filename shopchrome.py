"""Chrome for the cart run on a machine that has none (goal-to-board G10a, part E of its plan). Off unless config.json "cart-fill" is "on" and a factory sign-in is allowed here.

    python3 -I shopchrome.py fetch     the owner's press: one line of JSON for each step of the download, the last one {"t": "done"} or {"t": "error", "code"}
    python3 -I shopchrome.py state     {"have": "own" | "machine" | "", "bytes": what a download takes}

It is Chrome for Testing, one version, from Google's own store. The hash of the download and the hash of the unpacked folder are written here, in core, so nothing beside the files
vouches for them. use() counts the folder again before every start. It lives in ~/.hive/shop-tools, which only this account can open and no box sees.
A new version: change VERSION and PINS (`python3 -I shopchrome.py pin FILE.zip` prints a line of PINS), then run jlc-cart's tests/test_cart_guard.mjs and test_cart_fill.mjs with it: SHOP_CHROME=PATH."""
import fcntl, hashlib, json, os, platform, re, shutil, stat, subprocess, sys, tempfile, time, urllib.request, zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cartpack, shoplock

ROOT = cartpack.STATE / "shop-tools"
VERSION = "159.0.8154.112"
URL = "https://storage.googleapis.com/chrome-for-testing-public"
# this machine's chip: the store's name for it, the download's size and SHA-256, the unpacked size, and tree() of the unpacked folder
PINS = {
    "x86_64": {"name": "linux64", "bytes": 209036698, "sha": "6b10f4a9d82f26bff4c2ad4884f3ff955245de7cd8c9ec0745eee485fdd2f4eb",
               "open": 432772500, "tree": "df73a8613f3c10ec999e43430adc7c19803bdcb01d75332474577cb81cccb6a0"},
    "aarch64": {"name": "linux-arm64", "bytes": 207265436, "sha": "e843c235a8544e90d5db31d8113d49b3cffc40e57e3701280791a455c2994b5d",
                "open": 429471915, "tree": "3596963c994ff0f9fe130a446b413dd57f14776291bdff07bdf8bc412d094dc2"},
}
FETCH_S, QUIET_S, START_S = 30 * 60, 60, 60

class Bad(Exception):
    """busy, off, chip, room, net (no answer), cut (it stopped early), hash, disk; after it is in place: libraries (`names`), sandbox (Chrome's own can't work here; `fix`: the command for root), start."""
    def __init__(self, code, **more): super().__init__(code); self.code, self.more = code, more

def pin(): return PINS.get(platform.machine()) if sys.platform.startswith("linux") else None
def home(): return ROOT / f"chrome-{VERSION}"

def tree(top):
    """One hash over every file under TOP: its path, whether it runs, its size and its bytes. Anything that isn't a plain file or a folder is refused."""
    h = hashlib.sha256(); found = []
    def walk(d, rel):
        for e in os.scandir(d):
            m = e.stat(follow_symlinks=False).st_mode; n = rel + e.name
            if stat.S_ISDIR(m): walk(e.path, n + "/")
            elif stat.S_ISREG(m): found.append((n, e.path))
            else: raise Bad("hash")
    walk(top, "")
    for n, p in sorted(found, key=lambda f: os.fsencode(f[0])):
        with open(p, "rb") as f:
            s = os.fstat(f.fileno()); one = hashlib.file_digest(f, "sha256").hexdigest() if hasattr(hashlib, "file_digest") else _digest(f)
        h.update(os.fsencode(n) + b"\0" + (b"x" if s.st_mode & 0o100 else b"-") + f"\0{s.st_size}\0{one}\n".encode())
    return h.hexdigest()

def _digest(f):      # Python before 3.11
    h = hashlib.sha256()
    while (b := f.read(1 << 20)): h.update(b)
    return h.hexdigest()

def use():
    """The Chrome a run starts: this folder's own, counted again now; None when nothing was fetched and the machine's is used. Raises Bad when there is a copy and it isn't the
    pinned one: a changed copy never falls back to another browser unsaid."""
    if not shoplock.there(home()): return None
    p = pin()
    try:
        r, t = os.lstat(ROOT), os.lstat(home())
        if not p or not all(stat.S_ISDIR(s.st_mode) and s.st_uid == os.getuid() and not s.st_mode & 0o077 for s in (r, t)) or tree(home()) != p["tree"]: raise Bad("hash")
    except OSError: raise Bad("hash")
    return str(home() / "chrome")

def state():
    p = pin(); have = "own" if shoplock.there(home()) else "machine" if shutil.which("google-chrome") else ""
    return {"have": have, "bytes": p["bytes"] if p else 0}

# ---- the fetch
def download(url, to, p, say):
    h, n, told, end = hashlib.sha256(), 0, 0, time.monotonic() + FETCH_S
    try: r = urllib.request.urlopen(url, timeout=QUIET_S)
    except (OSError, ValueError): raise Bad("net")
    with r, open(to, "xb") as f:
        while True:
            try: b = r.read(1 << 20)
            except Exception: raise Bad("cut")       # a line that breaks shows in many ways, and none of them is a whole file
            if not b: break
            n += len(b); h.update(b)
            if n > p["bytes"]: raise Bad("hash")
            f.write(b)
            if time.monotonic() > end: raise Bad("cut")
            if n * 20 // p["bytes"] > told: told = n * 20 // p["bytes"]; say({"t": "fetching", "done": n, "of": p["bytes"]})
    if n < p["bytes"]: raise Bad("cut")
    if h.hexdigest() != p["sha"]: raise Bad("hash")

def unpack(z, to):
    """The zip's hash was right, so its names are the pinned ones. They still may not leave TO, and tree() has the last word."""
    to.mkdir(mode=0o700)
    with zipfile.ZipFile(z) as f:
        for i in f.infolist():
            _, _, n = i.filename.partition("/"); parts = n.split("/")
            if i.is_dir() or not n: continue
            if any(x in ("", ".", "..") for x in parts) or "\\" in n: raise Bad("hash")
            d = to / n; d.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            with f.open(i) as a, open(d, "xb") as b: shutil.copyfileobj(a, b, 1 << 20)
            os.chmod(d, 0o700 if i.external_attr >> 16 & 0o100 else 0o600)

def trial(chrome):
    """Does it start here, with its own sandbox? Raises Bad: libraries it lacks, a machine that refuses its sandbox, or anything else."""
    env = {k: os.environ[k] for k in ("HOME", "PATH", "LANG") if k in os.environ}
    try: gone = re.findall(r"^\s*(lib[\w.+-]{1,60}) => not found", subprocess.run(["ldd", chrome], capture_output=True, text=True, timeout=START_S, env=env).stdout, re.M)
    except (OSError, subprocess.SubprocessError): gone = []
    if gone: raise Bad("libraries", names=sorted(set(gone)))
    with tempfile.TemporaryDirectory(dir=ROOT, prefix=".try-", ignore_cleanup_errors=True) as d:
        p = subprocess.Popen([chrome, "--headless=new", "--disable-gpu", "--no-first-run", "--disable-background-networking", "--disable-component-update", "--host-resolver-rules=MAP * ~NOTFOUND",
                              f"--user-data-dir={d}", "--dump-dom", "data:text/html,<p>it-starts</p>"], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace", env=env, start_new_session=True)
        try: out = p.communicate(timeout=START_S)[0]
        except subprocess.TimeoutExpired: raise Bad("start")
        finally:
            try: os.killpg(p.pid, 9)
            except (ProcessLookupError, PermissionError): pass
            p.wait()
    if "<p>it-starts</p>" in out and not p.returncode: return
    raise Bad("sandbox", fix=fix()) if "No usable sandbox" in out else Bad("start")

def fix():
    """Ubuntu since 23.10 lets a program make the user namespaces Chrome's sandbox needs only when root names the program: the command that does it, or "" where that isn't why."""
    try: limited = Path("/proc/sys/kernel/apparmor_restrict_unprivileged_userns").read_text().strip() == "1"
    except OSError: limited = False
    if not limited or not re.fullmatch(r"[\w./-]+", str(ROOT)): return ""
    f = cartpack.STATE / "shop-chrome.apparmor"
    f.write_text(f"# installed by the Hive: its own Chrome may make its sandbox\nabi <abi/4.0>,\ninclude <tunables/global>\nprofile hive-shop-chrome {ROOT}/chrome-*/chrome flags=(unconfined) {{\n  userns,\n}}\n")
    return f"sudo install -m 644 {f} /etc/apparmor.d/hive-shop-chrome && sudo apparmor_parser -r /etc/apparmor.d/hive-shop-chrome"

def fetch(say=lambda o: None, url=URL):
    """The pinned Chrome in its place, or Bad. A second press while one runs is told so; one after it is in place only tries it again."""
    if not cartpack.on() or shoplock.may_sign_in(): raise Bad("off")
    p = pin()
    if not p: raise Bad("chip")
    try:
        cartpack.STATE.mkdir(mode=0o700, exist_ok=True); ROOT.mkdir(mode=0o700, exist_ok=True)
        if shoplock._link(ROOT): raise Bad("disk")
        os.chmod(ROOT, 0o700); fd = os.open(ROOT / "lock", os.O_RDWR | os.O_CREAT | os.O_CLOEXEC | os.O_NOFOLLOW, 0o600)
    except OSError: raise Bad("disk")
    try:
        try: fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError: raise Bad("busy")
        for d in ROOT.glob(".*-*"): _rm(d)       # what a fetch that was killed left: the lock is ours, so nobody is using it
        try: use_ = use()
        except Bad: _rm(home()); use_ = None     # a changed copy goes, and a fresh one comes
        if not use_:
            if shoplock.there(home()): raise Bad("disk")
            if shutil.disk_usage(ROOT).free < p["bytes"] + p["open"] + 2 ** 29: raise Bad("room", bytes=p["bytes"] + p["open"])
            new = Path(tempfile.mkdtemp(dir=ROOT, prefix=".new-"))
            try:
                download(f"{url}/{VERSION}/{p['name']}/chrome-{p['name']}.zip", new / "zip", p, say); say({"t": "checking"})
                unpack(new / "zip", new / "chrome")
                if tree(new / "chrome") != p["tree"]: raise Bad("hash")
                os.rename(new / "chrome", home())
            except (zipfile.BadZipFile, NotImplementedError): raise Bad("hash")
            finally: _rm(new)
        _older(); say({"t": "trying"}); trial(str(home() / "chrome"))
    except OSError: raise Bad("disk")
    finally: os.close(fd)

def _rm(p): shutil.rmtree(p, ignore_errors=True) if p.is_dir() and not p.is_symlink() else p.unlink(missing_ok=True)

def _older():
    """Versions this one replaces, unless a cart run or a sign-in may be using one: then the next fetch does it."""
    try: s = shoplock.take(True)
    except (shoplock.Busy, OSError): return
    try:
        for d in ROOT.glob("chrome-*"):
            if d != home(): _rm(d)
    finally: os.close(s)

def pin_line(z):
    with tempfile.TemporaryDirectory() as t:
        unpack(z, Path(t) / "c"); d = Path(z).read_bytes()
        return {"bytes": len(d), "sha": hashlib.sha256(d).hexdigest(), "open": sum(f.stat().st_size for f in (Path(t) / "c").rglob("*") if f.is_file()), "tree": tree(Path(t) / "c")}

if __name__ == "__main__":
    a = sys.argv[1:]; os.umask(0o077); tell = lambda o: print(json.dumps(o), flush=True)
    if a == ["state"]: tell(state())
    elif len(a) == 2 and a[0] == "pin": tell(pin_line(a[1]))
    elif a == ["fetch"]:
        try: fetch(tell); tell({"t": "done"})
        except Bad as x: tell({"t": "error", "code": x.code, **x.more}); sys.exit(1)
    else: sys.exit("shopchrome.py fetch | state")
