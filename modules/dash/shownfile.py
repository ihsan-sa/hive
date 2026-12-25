"""Opening what an agent may have written, for the page's viewers (cad.py, designs.py, chipfile.py, docs.py, needs_you.py).

Agents write projects/ and kb/, so a file there can be a link to one outside, lie in a folder that is a link, be a pipe that holds up
whoever reads it, or be swapped for one of these between a look and the opening. So a file is opened first, without waiting, and then the
open file is looked at: a plain one, and really at a place the page may show. dash.py has the same rule for its own file view (kb_src).
Programs that open files by themselves (KiCad, the 3D and chip readers, git) run in the sandbox's box where the sandbox is on: boxed().
With the sandbox off nobody is kept out of anything, so LINKED=True, for the notes and lists the Hive keeps itself, follows its owner's links."""
import contextlib, fcntl, importlib.util, json, os, re, secrets, shlex, stat, sys, time
from pathlib import Path

HOME = Path(os.environ.get("HIVE_HOME") or Path.home())
CACHE = Path(os.environ.get("HIVE_CAD_CACHE") or Path.home() / ".cache" / "hive-cad")   # cad.py's drawings and the past versions designs.py writes out
ALLOWED = None   # which names under the home folder may be shown: dash.py puts its own rule here (kb_parts_ok). None: a command line, which opens what its user can

NOTES_MAX = 16 << 20   # bytes of one file of comments


class Big(OSError): pass
class NoBox(OSError): """The sandbox is on and a program can't be put in its box."""


def may(at):
    """Whether a real path is one the page may show, or in the drawing cache. ~/projects and ~/kb may themselves be links to another disk."""
    if not ALLOWED or at.is_relative_to(CACHE.resolve()): return True
    for r in ("projects", "kb"):
        if at.is_relative_to(b := (HOME / r).resolve()): return bool(ALLOWED((r, *at.relative_to(b).parts)))
    home = HOME.resolve(); return at.is_relative_to(home) and bool(ALLOWED(at.relative_to(home).parts))


def _place(fd, p, root, linked=False):
    if linked and not sandboxed(): return
    at = Path(os.path.realpath(f"/proc/self/fd/{fd}" if os.path.exists("/proc/self/fd") else p))
    if not (may(at) if root is None else at.is_relative_to(Path(root).resolve())): raise OSError(f"{Path(p).name} isn't shown here")


def src(p, root=None, linked=False):
    """P open for reading (bytes), or OSError. A link is followed to where it leads, and that has to be a place the page may show, or in ROOT."""
    at = os.path.realpath(p)
    if not stat.S_ISREG(os.lstat(at).st_mode): raise OSError(f"{Path(p).name} is not a plain file")   # before it is opened: opening some devices does something
    fd = os.open(at, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode): raise OSError(f"{Path(p).name} is not a plain file")
        _place(fd, p, root, linked)
        return os.fdopen(fd, "rb")
    except BaseException: os.close(fd); raise


def data(p, most=-1, root=None, linked=False):
    with src(p, root, linked) as s: return s.read(most)


def text(p, most=-1, root=None, linked=False): return data(p, most, root, linked).decode(errors="replace").replace("\r\n", "\n")


def whole(p, most=NOTES_MAX):
    """The text of one of the Hive's own notes or lists. Big when it is over MOST bytes: half of it must not be taken for all of it."""
    b = data(p, most + 1, linked=True)
    if len(b) > most: raise Big(f"{Path(p).name} is over {most >> 20} MB, more than the page reads")
    return b.decode(errors="replace").replace("\r\n", "\n")


def ok(p, root=None):
    try: src(p, root).close(); return True
    except OSError: return False


def waits(p):
    """Whether opening P could hold a program up: it is there, and neither a file nor a folder."""
    try: m = os.stat(p).st_mode
    except (OSError, ValueError): return False
    return not (stat.S_ISREG(m) or stat.S_ISDIR(m))


def _folder(d, linked=False):
    fd = os.open(os.path.realpath(d), os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC)
    try: _place(fd, d, None, linked); return fd
    except BaseException: os.close(fd); raise


def write(p, words, linked=False):
    """Put WORDS at P, whole or not at all, in the folder that was looked at and never through a link."""
    p = Path(p); d = _folder(p.parent, linked); t = f".{p.name[:100]}.{secrets.token_hex(6)}"
    try:
        fd = os.open(t, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o666, dir_fd=d)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as o: o.write(words)
            os.replace(t, p.name, src_dir_fd=d, dst_dir_fd=d)
        except BaseException: os.unlink(t, dir_fd=d); raise
    finally: os.close(d)


def lockfile(p):
    """The file P open to be locked, made when it isn't there."""
    p = Path(p); d = _folder(p.parent, True)
    try: fd = os.open(p.name, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC, 0o666, dir_fd=d)
    finally: os.close(d)
    if not stat.S_ISREG(os.fstat(fd).st_mode): os.close(fd); raise OSError(f"{p.name} is not a plain file")
    return os.fdopen(fd, "r+b", buffering=0)


@contextlib.contextmanager
def locked(p, secs=5):
    """P locked. Agents can write there too, and one that never lets go must not hold the page up: OSError after SECS."""
    with lockfile(p) as f:
        end = time.monotonic() + secs
        while True:
            try: fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB); break
            except BlockingIOError:
                if time.monotonic() > end: raise OSError("something else is still writing these comments: try again in a moment") from None
                time.sleep(.03)
        yield f


_SANDBOX = []
def _sandbox():
    """core/sandbox.py, or None where there is none (asked again each time: it may be on its way)."""
    if not _SANDBOX:
        f = HOME / "core" / "sandbox.py"
        if not f.is_file(): return None
        spec = importlib.util.spec_from_file_location("h2_sandbox_shown", f); m = importlib.util.module_from_spec(spec)
        try: spec.loader.exec_module(m)
        except Exception as e: raise NoBox(f"core/sandbox.py doesn't load ({type(e).__name__})") from None
        _SANDBOX.append(m)
    return _SANDBOX[0]


def sandboxed():
    """sandbox.on(). Without core/sandbox.py, what the settings file says by the same rule."""
    s = _sandbox()
    if s: return s.on()
    try: v = json.loads((HOME / "settings.json").read_text())
    except FileNotFoundError: return False
    except (OSError, ValueError): return True
    return not isinstance(v, dict) or v.get("sandbox", "on") != "bare"


def boxed(cmd, out, env):
    """CMD as it is with the sandbox off. With it on, CMD in a box that sees what agents see, the tools and the drawing cache, all read-only but the
    folder OUT (None: nothing), with no network: a design can name any file on the disk (a sheet, a 3D model), and the program would open it. ENV: what CMD is told."""
    if not sandboxed(): return cmd
    s = _sandbox()
    if not s: raise NoBox("the sandbox is on, but core/sandbox.py is missing, so this isn't opened")
    if s.boxed_here(): return cmd
    read = [p for p in (HOME / "tools", HOME / "investigations", HOME / "archive", CACHE) if p.is_dir()]   # the page shows these two; no agent can write there
    try: argv, base = s.check_argv(shlex.join(cmd), read=read, write=[out] if out else [])
    except TypeError: raise NoBox("the sandbox is on, but this Hive's core is older than its app: update it to see this") from None
    except OSError as e: raise NoBox(f"the sandbox is on, and its box can't be made here ({e}), so this isn't opened") from None
    keep = {**base, **env, "KICAD_CONFIG_HOME": "/tmp/kicad", "XDG_CACHE_HOME": "/tmp/cache", "XDG_CONFIG_HOME": "/tmp/config"}
    return ["env", "-i", *(f"{k}={v}" for k, v in keep.items()), *argv]   # nothing of the page's own environment goes in


# ---------- which files a KiCad schematic is made of: cad.py draws them, designs.py follows them and their history ----------
SHEET = re.compile(r'\(property\s+"Sheet ?file"\s+"((?:[^"\\]|\\.)*)"')
MANY = 400   # sheets followed in one folder


def sheets_in(words):
    """The sheet files a schematic names, as it names them."""
    return {re.sub(r"\\(.)", r"\1", n) for n in SHEET.findall(words)}


def sheet_at(by, name):
    """The path of the sheet file NAME that the sheet BY names, from the folder BY's own path starts in, the design's. KiCad looks from the folder of the sheet that names it, and fills in no ${…} there."""
    return os.path.normpath(os.path.join(os.path.dirname(by), name))


def sheets(stem, here, read):
    """The sheets of the design STEM, as paths from its folder: its root schematic, the ones that names, the ones those name, and any beside it that
    no other design there uses. HERE: the names of the KiCad files in the folder. READ(paths) gives {path: sheets_in(it)}, without what it can't read."""
    root = lambda s: {s + ".kicad_sch"}.intersection(here); others = {n[:-10] for n in here if n.endswith((".kicad_pcb", ".kicad_pro"))} - {stem}
    below = {}
    def follow(todo, most):
        while todo and len(below) < most:
            got = read(sorted(todo)); below.update({p: {sheet_at(p, n) for n in got.get(p, ())} for p in todo})
            todo = {k for p in todo for k in below[p]} - below.keys()
    def of(s):
        out, todo = set(), root(s)
        while todo: out |= todo; todo = {k for p in todo for k in below.get(p, ())} - out
        return out
    follow(root(stem), MANY); mine = of(stem)
    follow({n for s in others for n in root(s)} - below.keys(), len(below) + MANY); theirs = {p for s in others for p in of(s)}
    return mine | {n for n in here if n.endswith(".kicad_sch") and n not in theirs}


_SHEETS = {}
def names_of(x):
    """sheets_in() of the schematic X as it is on the disk, kept until it is saved again."""
    x = str(x)
    with src(x) as s:
        st = os.fstat(s.fileno()); k = st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns; was = _SHEETS.get(x)
        if was and was[0] == k: return was[1]
        got = sheets_in(s.read(64 << 20).decode(errors="replace"))
    if len(_SHEETS) > 5000: _SHEETS.clear()
    _SHEETS[x] = k, got; return got


def sheets_of(f):
    """sheets() of the board or schematic F as it is on the disk now. Some may not be there."""
    d = f.parent; here = [e.name for e in os.scandir(d) if e.name.endswith((".kicad_pcb", ".kicad_sch", ".kicad_pro"))]
    def read(ps):
        out = {}
        for p in ps:
            with contextlib.suppress(OSError, ValueError): out[p] = names_of(os.path.join(d, p))
        return out
    return sheets(f.stem, here, read)
