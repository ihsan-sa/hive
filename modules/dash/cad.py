"""KiCad boards and schematics for the side panel's viewer (web/js/preview/cad.js).

KiCad draws them: kicad-cli exports one SVG per board layer and one per schematic sheet, cached by the files' hash in
~/.cache/hive-cad/<sha>/. This module adds the index the viewer needs to make them clickable (parts, pads, nets, tracks,
vias, wires, labels, pins), read from the files' s-expressions, all in the SVGs' own coordinates (board and sheet mm).
Nothing here edits a file. dash.py loads it on first use (cad_mod()) and serves /api/cad/*.
"""
import concurrent.futures, contextlib, gzip, hashlib, importlib.util, itertools, json, math, os, re, shutil, subprocess, sys, tempfile, threading, time, types
from pathlib import Path


def _one(name):
    """A module beside this one, one copy for the whole page."""
    if name not in sys.modules:
        s = importlib.util.spec_from_file_location(name, Path(__file__).resolve().with_name(name + ".py")); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); sys.modules[name] = m
    return sys.modules[name]


S = _one("shownfile")   # how a file an agent may have written is opened
R = _one("pcbray")      # the boards the ray tracer has on the card
B = _one("pcbbody")     # a stand-in for a part model that is missing

CACHE = Path(os.environ.get("HIVE_CAD_CACHE") or Path.home() / ".cache" / "hive-cad")
SPARE = Path(os.environ.get("HIVE_PART_MODELS") or S.HOME / "tools" / "part-models")   # models for parts whose own board has none (pcbbody.py spare)
VERSION = 5   # bump when the index's shape changes, so old caches are rebuilt
_LOCKS, _LOCKS_LOCK = {}, threading.Lock()
MAX_FILE = 64 * 1048576


def kicad_cli():
    """The newest kicad-cli: on PATH, else the tools tree (~/tools/versions/kicad/<v>/bin)."""
    w = shutil.which("kicad-cli")
    if w: return w
    vs = sorted((Path.home() / "tools" / "versions" / "kicad").glob("*/bin/kicad-cli"), key=lambda p: [int(x) if x.isdigit() else 0 for x in p.parts[-3].split(".")])
    if vs: return str(vs[-1])
    raise FileNotFoundError("KiCad isn't installed here (no kicad-cli)")


# ---------- s-expressions ----------
_TOK = re.compile(r'\(|\)|"(?:[^"\\]|\\.)*"|[^\s()"]+')


def sexpr(text):
    """KiCad's s-expression text as nested lists; quoted strings lose their quotes."""
    stack, cur = [], []
    for m in _TOK.finditer(text):
        t = m.group()
        if t == "(": stack.append(cur); cur = []
        elif t == ")":
            if not stack: break
            done, cur = cur, stack.pop(); cur.append(done)
        elif t[0] == '"': cur.append(t[1:-1].replace('\\"', '"').replace("\\\\", "\\"))
        else: cur.append(t)
    return cur[0] if cur else []


def kids(n, key):
    return [c for c in n if isinstance(c, list) and c and c[0] == key]


def kid(n, key):
    for c in n:
        if isinstance(c, list) and c and c[0] == key: return c
    return None


def num(v, d=0.0):
    try: return float(v)
    except (TypeError, ValueError): return d


def xy(n, key="at"):
    a = kid(n, key)
    return (num(a[1]), num(a[2]), num(a[3]) if a and len(a) > 3 and not isinstance(a[3], list) else 0.0) if a else (0.0, 0.0, 0.0)


def prop(n, name):
    for p in kids(n, "property"):
        if len(p) > 2 and p[1] == name: return p[2]
    return ""


_OWN = {"Reference", "Value", "Footprint", "Sheetname", "Sheetfile", "KiLib_Generator"}   # shown in their own places, or KiCad's own bookkeeping


def fields(n):
    """A part's own fields (part number, supplier, tolerance, …) whatever the design calls them: {name: text}, empty ones left out."""
    out = {}
    for p in kids(n, "property"):
        if len(p) > 2 and isinstance(p[1], str) and isinstance(p[2], str) and p[1] not in _OWN and not p[1].startswith("ki_") and p[2].strip() not in ("", "~") and len(out) < 40: out[p[1][:80]] = p[2][:400]
    return out


def rot(x, y, deg):
    """Rotate (x, y) by deg counter-clockwise as seen on screen (y down), as KiCad turns parts."""
    if not deg: return x, y
    r = math.radians(deg); c, s = math.cos(r), math.sin(r)
    return x * c + y * s, -x * s + y * c


def r4(v): return round(v, 4)


# ---------- cache ----------
def _sha(files):
    """The hash of these files: their bytes, and their names from the first one's folder, or from the shared folder of part models."""
    h = hashlib.sha256(str(VERSION).encode()); had = _BEGUN.get(files[0]); rest = files
    if had and had[0] == _stats(files[:1]): h, rest = had[1].copy(), files[1:]
    for f in rest:
        shared = f.is_relative_to(SPARE); h.update(os.path.relpath(f, SPARE if shared else files[0].parent).encode("utf-8", "surrogateescape")); h.update(b"\0")
        with S.src(f, SPARE if shared else None) as s:
            while len(b := s.read(1 << 24)) == 1 << 24: h.update(b)
            h.update(b)   # a short read is the last one: every read and every update waits its turn with whatever else the page is doing
    return h.hexdigest()[:24]


_BEGUN = {}   # {board: (its _stats, _sha's hash with that board in it)}: _ahead has its bytes in hand, and a big one takes long to read again in a busy page
def _begin(f, now, b):
    """_sha of a list that starts with the board F, begun with its bytes B. NOW: its _stats from before they were read."""
    if f.is_relative_to(SPARE): return
    h = hashlib.sha256(str(VERSION).encode() + f.name.encode("utf-8", "surrogateescape") + b"\0"); h.update(b)
    if len(_BEGUN) > 50: _BEGUN.clear()
    _BEGUN[f] = now, h


def _lock(key):
    with _LOCKS_LOCK: return _LOCKS.setdefault(key, threading.Lock())


JOB_MEM = os.environ.get("HIVE_CAD_MEM", "6G")   # a big board can need GBs to export: each job runs in a memory scope of its own, so an overrun ends that job, not the dash
AHEAD = threading.local()   # .job is set in warm.py's thread, which draws what nobody has asked for yet: its jobs give way to the rest of the machine ({"fast": True}: no longer) and get less memory
AHEAD_MEM = os.environ.get("HIVE_WARM_MEM", "3G")
_AHEAD_N = itertools.count(1)
TOO_BIG = "too big to draw here: it needed more than %s of memory" % JOB_MEM

_scope_ok = None


class TooBig(RuntimeError): pass
class Changed(RuntimeError): pass   # the files were saved again while KiCad drew them: that drawing is thrown away


def _steady(make, tries=3):
    """make() again when the design was saved under it, so what is kept under a hash is always the drawing of those bytes."""
    for i in range(tries):
        try: return make()
        except Changed:
            if i == tries - 1: raise RuntimeError("the design is being saved again and again; it is drawn when it rests")
            time.sleep(1.5)


def _beside(rel, name):
    """The path from home of a file next to rel. Kept out of the cache: two folders can hold the same bytes."""
    return (rel.rsplit("/", 1)[0] + "/" if rel and "/" in rel else "") + name


DRAW_SLICE = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "systemd" / "user" / "hive-draw.slice"   # where this file is, a 3D drawing somebody waits for runs in that slice. Taking the file away turns it off

JOBS = Path(f"/sys/fs/cgroup/user.slice/user-{os.getuid()}.slice/user@{os.getuid()}.service/app.slice")   # the agents and their jobs, beside hive.slice
_waits, _waits_lock = [0], threading.Lock()


@contextlib.contextmanager
def _aside():
    """While somebody waits for a board's first 3D picture, the agents' jobs (JOBS) get the processor only when nothing of the app's wants it, as in a phone call (phone.py aside). hive.slice has ten times
    their weight already, but with a hundred of them waiting each thread of the drawing still queues behind their turns. Where DRAW_SLICE is, so that its off switch is this one's too.
    Straight into the kernel's switch: phone.py's way, a setting of systemd's, is one file for both, and a drawing that ends would end a call's too. Left on by an app that died, it goes off after the next drawing."""
    def put(x):
        try: (JOBS / "cpu.idle").write_text(x)
        except OSError: pass   # no such switch here: as ever
    def call():
        try: return "CPUWeight=idle" in (Path(os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}") / "systemd/user.control/app.slice.d/50-CPUWeight.conf").read_text()
        except OSError: return False
    on = DRAW_SLICE.is_file()
    if on:
        with _waits_lock: _waits[0] += 1; put("1")
    try: yield
    finally:
        if on:
            with _waits_lock:
                _waits[0] -= 1
                if not _waits[0]:
                    put("0")
                    if call(): put("1")   # looked at after: a call that began meanwhile sets it itself, or is seen here


def _scoped(cmd, first=False):
    """cmd in its own systemd --user scope (MemoryMax=JOB_MEM, no swap) when this machine has one, else as it is. FIRST: beside the app itself, in DRAW_SLICE, unless it is drawn ahead."""
    global _scope_ok
    if _scope_ok is None:
        w = shutil.which("systemd-run")
        try: _scope_ok = bool(w) and subprocess.run([w, "--user", "--scope", "--quiet", "-p", "MemoryMax=" + JOB_MEM, "true"], capture_output=True, timeout=20).returncode == 0
        except (OSError, subprocess.SubprocessError): _scope_ok = False
    job = getattr(AHEAD, "job", None)
    if not _scope_ok: return ["nice", "-n", "15", *cmd] if job and not job["fast"] else cmd
    mem, more = JOB_MEM, []
    if job:
        mem = AHEAD_MEM; job["unit"] = f"hive-warm-{os.getpid()}-{next(_AHEAD_N)}"   # named, so that warm.hurry() can raise its share while it runs
        more = ["--unit", job["unit"], *([] if job["fast"] else ["-p", "CPUWeight=20"])]
    if not job or job["fast"]:
        more += ["-p", "CPUWeight=1000"]   # somebody waits for it: ahead of the other jobs in its slice
        if first and DRAW_SLICE.is_file(): more += ["--slice", DRAW_SLICE.name]   # ... and, as a weight counts only within a slice, out of the agents' one (app.slice), which gets a tenth of hive.slice's share
    return ["systemd-run", "--user", "--scope", "--quiet", "--collect", *more, "-p", "MemoryMax=" + mem, "-p", "MemorySwapMax=0", *cmd]


SHM = Path("/dev/shm")


class _Ram39(tempfile.TemporaryDirectory):   # Rocky 9's Python 3.9 has no ignore_cleanup_errors
    def cleanup(self):
        try: super().cleanup()
        except OSError: shutil.rmtree(self.name, ignore_errors=True)

def _ram(prefix):
    """A work folder in memory, gone when it is closed. One that can't be emptied doesn't break the drawing."""
    return tempfile.TemporaryDirectory(prefix=prefix, dir=SHM, ignore_cleanup_errors=True) if sys.version_info >= (3, 10) else _Ram39(prefix=prefix, dir=SHM)

def _settings(ram):
    """KiCad's settings for one job, a copy in memory: {its variable: the folder}. As it ends, kicad-cli saves six settings files and waits for the disk
    twice for each: 20 s and more when others are writing, for a drawing of 2 s. {} where there is no such memory: it uses its own folder, as ever."""
    try:
        now = Path(os.environ.get("KICAD_CONFIG_HOME") or Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "kicad")
        if now.is_dir(): shutil.copytree(now, ram, dirs_exist_ok=True, ignore=shutil.ignore_patterns("*.kicad-save-*", "kicad_common[!.]*"))   # not what a stopped save left
    except (OSError, shutil.Error): return {}
    return {"KICAD_CONFIG_HOME": str(ram)}


def _job(cmd, timeout, out, first=False):
    """_job_in, with KiCad's settings in memory while it runs."""
    try: ram = _ram("hive-kicad-")
    except OSError: return _job_in(cmd, timeout, out, {}, first)
    with ram: return _job_in(cmd, timeout, out, _settings(ram.name), first)


def _job_in(cmd, timeout, out, more, first=False):
    """CMD run to its end. OUT: the folder its result goes in, the only one it can write to where the sandbox is on (S.boxed)."""
    env = {"KICAD_CLI_NO_SPLASH": "1", **more}
    p = subprocess.run(_scoped(S.boxed(cmd, out, env), first), capture_output=True, text=True, errors="replace", timeout=timeout, env={**os.environ, **env})
    if p.returncode in (-9, 137): raise TooBig(TOO_BIG)   # SIGKILL: the scope's memory limit (or the kernel's) ended it; 137 is how the box says so
    return p


def _run(args, out, timeout=180):
    return _job([kicad_cli(), *args], timeout, out)


def _look(f):
    """ValueError when KiCad would come by something that isn't a file: beside the design, or a sheet it names. A pipe there would hold KiCad up."""
    def plain(x):
        if S.waits(x): raise ValueError(f"{x.name} beside this design is not a plain file, so it isn't drawn")
    for x in f.parent.iterdir():
        if x.suffix.startswith(".kicad_") or x.name.endswith("-lib-table"): plain(x)
    todo, seen = [f] if f.suffix == ".kicad_sch" else [], set()
    while todo and len(seen) < 400:
        a = todo.pop()
        if a in seen: continue
        seen.add(a); plain(a)
        try: names = S.sheets_in(S.text(a, MAX_FILE))
        except OSError: continue   # not there, or not ours to read: KiCad draws the rest
        todo += [Path(os.path.normpath(f.parent / n)) for m in names for n in {m, S.sheet_at(os.path.relpath(a, f.parent), m)}]


def _new(p, words):
    """A file of this module's own in the cache: put there whole, never through a link a job left at its name."""
    S.write(p, words)


def cache_file(sha, name):
    """A cached drawing (an SVG, a 3D model.glb, a board face's .webp or a chip's shapes.bin), or None: sha is the hash an index gave, name one of the files it lists."""
    if not re.fullmatch(r"[0-9a-f]{24}", sha or "") or not re.fullmatch(r"[A-Za-z0-9_.-]+\.(svg|glb|bin|webp)", name or ""): return None
    f = CACHE / sha / name
    if name == FIRST and not f.is_file(): f = f.with_name("model.glb")   # the whole board came in since the page was told of this one
    if not f.is_file() and name.endswith(".ink.svg"): _ink(f.with_name(name[:-8] + ".svg"), f)
    return f if f.is_file() and not f.is_symlink() else None   # a job can leave a link there: it leads nowhere


FIRST = "first.glb"   # a board without its copper, there while that is drawn (glb_first)
PACK_FROM = 1 << 20   # bytes: a smaller model packs in a few ms each time
def packed_model(f, read):
    """(the 3D model F gzipped, what to call once it is sent) for a browser, or None when F isn't a big model. A 100G card is 72 MB and took 1.3 s to
    pack at every opening: it is packed once, quickly, and kept beside the model, where cache_file never gives it out by name. READ: how a cached file is read."""
    if f.suffix != ".glb" or f.stat().st_size < PACK_FROM: return None
    z = f.with_name(f.name + ".gz")
    try:
        if z.stat().st_mtime_ns >= f.stat().st_mtime_ns: return read(z), lambda: None
    except OSError: pass
    b = gzip.compress(read(f), 1)
    if f.name == FIRST: return b, lambda: None   # gone in seconds
    def keep():
        t = z.with_name(f".{z.name}.{os.getpid()}-{threading.get_ident()}")
        try:
            with open(t, "xb") as o: o.write(b); o.flush(); os.fsync(o.fileno())   # whole on the disk before it has its name: a power cut can't leave half a model there
            os.replace(t, z)
        except OSError: t.unlink(missing_ok=True)   # a full disk, or the folder was cleared away: the browser has its model all the same
    return b, keep


def _ink(src, dst):
    """A sheet's drawing without its paper and other pale fills, so two versions can be laid over each other as masks (compare.js)."""
    if not src.is_file() or src.is_symlink(): return
    pale = lambda m: m[1] + "none" if sum(k * int(m[2][i:i + 2], 16) for k, i in ((.299, 0), (.587, 2), (.114, 4))) > 215 else m[0]
    _new(dst, re.sub(r"\b((?:fill|stroke):)#([0-9A-Fa-f]{6})", pale, S.text(src)))


def _boxed_svg(src, dst, box):
    """KiCad's SVG with its view cut to box (x, y, w, h in the drawing's own mm), kept as KiCad drew it otherwise."""
    t = S.text(src, root=Path(src).parent)
    x, y, w, h = box
    t = re.sub(r'width="[^"]*mm" height="[^"]*mm" viewBox="[^"]*"', f'width="{w:.4f}mm" height="{h:.4f}mm" viewBox="{x:.4f} {y:.4f} {w:.4f} {h:.4f}"', t, count=1)
    t = re.sub(r"<title>.*?</title>", "", t, count=1, flags=re.S)
    _new(dst, t)


# ---------- boards ----------
LAYER_ORDER = ["Edge.Cuts", "F.Fab", "F.CrtYd", "F.SilkS", "F.Mask", "F.Cu", "In1.Cu", "In2.Cu", "In3.Cu", "In4.Cu", "In5.Cu", "In6.Cu", "B.Cu", "B.Mask", "B.SilkS", "B.CrtYd", "B.Fab", "Dwgs.User", "Cmts.User"]
SHOW = {"Edge.Cuts", "F.SilkS", "B.SilkS", "F.Cu", "B.Cu"} | {f"In{i}.Cu" for i in range(1, 31)}


def _pcb_layers(root):
    """The board's layers as (canonical, display name, kind), copper first in stack order, then the useful user layers."""
    out = {}
    for L in (kid(root, "layers") or [])[1:]:
        if isinstance(L, list) and len(L) >= 3:
            canon = L[1]; out[canon] = (canon, L[3] if len(L) > 3 and isinstance(L[3], str) else canon, L[2])
    cu = [v for k, v in out.items() if k.endswith(".Cu")]
    cu.sort(key=lambda v: (0 if v[0] == "F.Cu" else 2 if v[0] == "B.Cu" else 1, int(re.sub(r"\D", "", v[0]) or 0)))
    rest = [out[k] for k in LAYER_ORDER if k in out and not k.endswith(".Cu")]
    return cu + rest


def _bbox(pts):
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return [min(xs), min(ys), max(xs), max(ys)] if pts else None


def _shape_pts(g):
    """The points of a graphic item (line, rect, arc, circle, poly), enough for a bounding box."""
    pts = []
    for k in ("start", "mid", "end", "center"):
        a = kid(g, k)
        if a: pts.append((num(a[1]), num(a[2])))
    if g[0].endswith("circle") and kid(g, "center") and kid(g, "end"):
        (cx, cy), (ex, ey) = (num(kid(g, "center")[1]), num(kid(g, "center")[2])), (num(kid(g, "end")[1]), num(kid(g, "end")[2]))
        r = math.hypot(ex - cx, ey - cy); pts += [(cx - r, cy - r), (cx + r, cy + r)]
    if g[0].endswith("rect") and kid(g, "start") and kid(g, "end"):
        (x0, y0), (x1, y1) = pts[0], pts[1]; pts += [(x0, y1), (x1, y0)]
    pl = kid(g, "pts")
    if pl: pts += [(num(p[1]), num(p[2])) for p in kids(pl, "xy")]
    return pts


def _arc_pts(s, m, e, n=8, whole=False):
    """An arc through start, mid, end as n short segments' points. whole: with the points where it reaches furthest left, right, up and down, for a true size."""
    (ax, ay), (bx, by), (cx, cy) = s, m, e
    d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
    if abs(d) < 1e-9: return [s, e]
    ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d
    uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d
    r = math.hypot(ax - ux, ay - uy)
    a0, a1, am = (math.atan2(p[1] - uy, p[0] - ux) for p in (s, e, m))
    def between(a, lo, hi):   # is a on the way from lo to hi going counter-clockwise (in atan2's sense)?
        return (a - lo) % (2 * math.pi) <= (hi - lo) % (2 * math.pi)
    sweep = (a1 - a0) % (2 * math.pi)
    if not between(am, a0, a1): sweep -= 2 * math.pi
    turns = [sweep * i / n for i in range(n + 1)]
    if whole: turns = sorted({*turns, *(t for t in ((q * math.pi / 2 - a0) % (2 * math.pi) - (2 * math.pi if sweep < 0 else 0) for q in range(4)) if 0 < t / sweep < 1)}, key=abs)
    return [(ux + r * math.cos(a0 + t), uy + r * math.sin(a0 + t)) for t in turns]


def _edge_lines(g, place=lambda x, y: (x, y)):
    """A shape of the board's edge as lines to measure from: each a list of points, or [cx, cy, r] for a circle."""
    at = lambda k, g=g: tuple(num(v) for v in kid(g, k)[1:3]) if kid(g, k) else None
    a, m, e, c, kind = at("start"), at("mid"), at("end"), at("center"), g[0].split("_")[1]; pts = []
    if kind == "circle" and c and e: x, y = place(*c); return [[r4(x), r4(y), r4(math.hypot(e[0] - c[0], e[1] - c[1]))]]
    if kind == "line" and a and e: pts = [a, e]
    elif kind == "arc" and a and m and e: pts = _arc_pts(a, m, e, 32, True)
    elif kind == "rect" and a and e: pts = [a, (e[0], a[1]), e, (a[0], e[1]), a]
    elif kind == "poly":
        for p in (kid(g, "pts") or [0])[1:]:
            if p[0] == "xy": pts.append((num(p[1]), num(p[2])))
            elif p[0] == "arc" and at("start", p) and at("mid", p) and at("end", p): pts += _arc_pts(at("start", p), at("mid", p), at("end", p), 32, True)
        pts += pts[:1]
    elif kind == "curve":   # four points a bend is drawn from
        q = [(num(p[1]), num(p[2])) for p in kids(kid(g, "pts") or [], "xy")]
        if len(q) == 4: pts = [tuple(sum(k * p[a] for k, p in zip(((1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3), q)) for a in (0, 1)) for t in (i / 32 for i in range(33))]
    out = [[r4(v) for v in place(*p)] for p in pts]; out = [p for i, p in enumerate(out) if not i or p != out[i - 1]]
    return [out] if len(out) > 1 else []


INDEX = 2   # bump when pcb_index reads more from a board: the drawings kept are still good, only the file is read again
_NOT = {"uuid", "tstamp", "tedit", "locked", "filled_polygon", "fill_segments", "zone_layer_connections"}   # a name, or what KiCad works out again


def _said(n, but=()):
    """An item's words in one line, to tell whether two are alike: without its id, what is off, the parts named in BUT, and digits past 0.1 µm."""
    def one(c): return _said(c) if isinstance(c, list) else str(r4(float(c))) if re.fullmatch(r"-?\d+\.\d{4,}", c) else c
    return "(" + " ".join(one(c) for c in n if not isinstance(c, list) or c and c[0] not in _NOT and c[0] not in but and c[1:] not in (["no"], ["none"])) + ")"


def _mark(words): return hashlib.blake2s("\n".join(sorted(words)).encode("utf-8", "surrogateescape"), digest_size=4).hexdigest()


def _value(n, key, d=""):
    a = kid(n or [], key); return a[1] if a and len(a) > 1 and isinstance(a[1], str) else d


MADE = re.compile(r"(\*|F&B|[FB]|In\d+)\.(Cu|Mask|Paste|SilkS)$")   # the layers a factory makes
_FP_SET = ("clearance", "solder_mask_margin", "solder_paste_margin", "solder_paste_ratio", "solder_paste_margin_ratio", "zone_connect", "thermal_width", "thermal_gap")
_SETUP = ("pad_to_mask_clearance", "solder_mask_min_width", "pad_to_paste_clearance", "pad_to_paste_clearance_ratio", "allow_soldermask_bridges_in_footprints", "tenting", "covering", "plugging", "capping", "filling")
_PAD = ("at", "size", "drill", "layers", "net", "pinfunction", "pintype", "roundrect_rratio", "chamfer_ratio", "chamfer")
_VIA = ("at", "size", "drill", "layers", "net", "free")


def _zone_rules(z):
    """What a pour is made by, or what a keep-out keeps out: {rule: value}."""
    out = {}; joins, fill, keep = kid(z, "connect_pads"), kid(z, "fill"), kid(z, "keepout")
    if keep: return {"keepout": " ".join(k[0] for k in keep[1:] if isinstance(k, list) and k[1:] == ["not_allowed"])}
    if joins: out["connect"] = next((w for w in joins[1:] if isinstance(w, str)), "thermal"); out["clearance"] = str(num(_value(joins, "clearance")))
    if kid(z, "min_thickness"): out["min"] = str(num(_value(z, "min_thickness")))
    if num(_value(z, "priority")): out["priority"] = _value(z, "priority")
    for k in fill or []:
        if isinstance(k, list) and len(k) > 1 and isinstance(k[1], str) and k[0] not in ("filled_areas_thickness",): out[k[0]] = str(num(k[1])) if re.fullmatch(r"-?[\d.]+", k[1]) else k[1]
    return out


def _stack(root):
    """The board's layers as they are built up, top first: [[name, what it is made of]], and the finish of its copper."""
    out = []; st = kid(kid(root, "setup") or [], "stackup")
    for L in st or []:
        if not isinstance(L, list): continue
        if L[0] == "layer" and len(L) > 1:
            t = [str(num(_value(L, "thickness"))) + " mm"] if kid(L, "thickness") else []; er = _value(L, "epsilon_r")
            out.append([L[1], ", ".join([*t, *filter(None, (_value(L, "material"), "εr " + er if er else "", _value(L, "color")))])])
        elif L[0] == "copper_finish": out.append(["finish", _value(st, "copper_finish")])
    return out


def pcb_index(root):
    """Parts, pads, nets, tracks, vias, zones, edge and print of a parsed board, in board mm.
    A track: [x0, y0, x1, y1, width, layer, net], and with the mask left open over it how far (8th). A via: [x, y, size, drill, net, [layers]], and a mark of
    its other settings when it has any (7th). A pad: [name, x, y, w, h, turn, shape, net, drill, [copper layers], how round its corners are, a slot's other
    width, its place in padsets (kind and layers)], then {hole: where the hole is when that isn't its middle, cut: [how much, corners], more: a mark of its other settings}."""
    nets, net_id, by_num = [""], {"": 0}, {}
    for n in kids(root, "net"):   # KiCad 9 and older: a table of (net N "name")
        if len(n) >= 3:
            if n[2] not in net_id: net_id[n[2]] = len(nets); nets.append(n[2])
            by_num[n[1]] = net_id[n[2]]
    def net(n):
        a = kid(n, "net")
        if not a or len(a) < 2: return 0
        if len(a) == 2 and by_num: return by_num.get(a[1], 0)   # (net N): the number in the table above, which need not be the place in it
        name = a[2] if len(a) > 2 else a[1]
        if name not in net_id: net_id[name] = len(nets); nets.append(name)
        return net_id[name]
    layers = _pcb_layers(root); lidx = {c: i for i, (c, _, _) in enumerate(layers)}; copper = {c: i for c, i in lidx.items() if c.endswith(".Cu")}
    on = lambda n: [l for l in (kid(n, "layers") or kid(n, "layer") or [0])[1:] if isinstance(l, str)]
    def track(s, pts):   # with the mask open over it, it has the mask's layer beside its own
        ls = on(s); row = [num(_value(s, "width", .2)), next((copper[l] for l in ls if l in copper), -1), net(s)] + ([num(_value(s, "solder_mask_margin"))] if len(ls) > 1 else [])
        return [[r4(p[0]), r4(p[1]), r4(q[0]), r4(q[1]), *row] for p, q in zip(pts, pts[1:])]
    tracks, vias, fps, zones, outline, marks, rest, padsets = [], [], [], [], [], [], {}, {}
    left = lambda kind, words: rest.setdefault(kind, []).append(words)
    for s in kids(root, "segment"): tracks += track(s, [xy(s, "start")[:2], xy(s, "end")[:2]])
    for a in kids(root, "arc"): tracks += track(a, _arc_pts(xy(a, "start")[:2], xy(a, "mid")[:2], xy(a, "end")[:2]))
    for v in kids(root, "via"):
        x, y, _ = xy(v); more = _said([c for c in v[1:] if isinstance(c, list)], _VIA)
        vias.append([r4(x), r4(y), num(_value(v, "size", .6)), num(_value(v, "drill", .3)), net(v), [lidx.get(l, -1) for l in on(v)]] + ([_mark([more])] if more != "()" else []))
    for z in kids(root, "zone"):
        poly = kid(kid(z, "polygon") or [], "pts")
        pts = [(r4(num(p[1])), r4(num(p[2]))) for p in kids(poly or [], "xy")]
        fill = [[lidx.get(_value(f, "layer"), -1), [(r4(num(p[1])), r4(num(p[2]))) for p in kids(kid(f, "pts") or [], "xy")]] for f in kids(z, "filled_polygon")]   # the copper as poured: [layer, points]
        if pts: zones.append({"net": net(z), "layers": [lidx.get(l, -1) for l in on(z)], "name": _value(z, "name"), "pts": pts, "fill": fill, "rules": _zone_rules(z)})
    def edge_of(g, place=lambda x, y: (x, y)):
        if not isinstance(g, list) or not g or not re.fullmatch(r"(gr|fp)_(line|arc|rect|circle|poly|curve)", str(g[0])) or _value(g, "layer") != "Edge.Cuts": return False
        outline.extend(_edge_lines(g, place)); return True
    for g in root[1:]:
        if not isinstance(g, list) or not g or edge_of(g): continue
        k, ls = str(g[0]), on(g)
        if k.startswith("gr_") and any(l in lidx and MADE.match(l) for l in ls):   # print, mask and copper drawn by hand
            words = g[1] if k.startswith("gr_text") and len(g) > 1 and isinstance(g[1], str) else ""; box = _bbox(_shape_pts(g))
            if words:
                x, y, turn = xy(g); size = kid(kid(kid(g, "effects") or [], "font") or [], "size") or [0, 1, 1]; w, h = len(max(words.split("\\n"), key=len)) * num(size[2]), num(size[1]) * 1.5 * (words.count("\\n") + 1)
                side = _said(kid(g, "effects") or []); at = 0 if "right" not in side and "left" not in side else .5 if ("left" in side) != ("mirror" in side) else -.5
                box = _bbox([(x + a, y + b) for a, b in (rot(w * (at + dx), h * dy, turn) for dx in (-.5, .5) for dy in (-.5, .5))])
            marks.append([lidx[next(l for l in ls if l in lidx and MADE.match(l))], k[3:], words, [r4(v) for v in box or [0, 0, 0, 0]], _mark([_said(g)])])
        elif k == "setup":
            left("setup", _said(g, (*_SETUP, "stackup", "pcbplotparams"))); left("plot", _said(kid(g, "pcbplotparams") or []))
        elif k not in ("segment", "arc", "via", "zone", "footprint", "net", "general", "layers", "version", "generator", "generator_version", "group", "generated"): left("page" if k in ("paper", "title_block") else "drawing" if k.startswith("gr_") or k in ("dimension", "target") else k, _said(g))
    left("layers", " ".join(d for _, d, _ in layers))
    for f in kids(root, "footprint"):
        fx, fy, fr = xy(f); side = "B" if _value(f, "layer", "F.Cu").startswith("B.") else "F"
        place = lambda px, py: (fx + rot(px, py, fr)[0], fy + rot(px, py, fr)[1])
        ref, val = prop(f, "Reference"), prop(f, "Value")
        if not ref:   # KiCad 6/7 kept these as fp_text
            for t in kids(f, "fp_text"):
                if len(t) > 2 and t[1] == "reference": ref = t[2]
                elif len(t) > 2 and t[1] == "value": val = t[2]
        pads, crt, allp, art = [], [], [], {}
        for p in kids(f, "pad"):
            px, py, pr = xy(p); ax, ay = hx, hy = place(px, py); sz = kid(p, "size") or [0, 0, 0]; w, h = num(sz[1]), num(sz[2]) if len(sz) > 2 else num(sz[1]); x = {}
            dr = kid(p, "drill") or [0]; dw = [num(v) for v in dr[1:] if isinstance(v, str) and v != "oval"]; off = kid(dr, "offset")
            if off and (num(off[1]) or num(off[2])): dx, dy = rot(num(off[1]), num(off[2]), pr); ax, ay = ax + dx, ay + dy; x["hole"] = [r4(hx), r4(hy)]   # the copper's middle: the hole stays where the pad is
            cut = kid(p, "chamfer")
            if cut and num(_value(p, "chamfer_ratio")): x["cut"] = [num(_value(p, "chamfer_ratio")), [c for c in cut[1:] if isinstance(c, str)]]
            more = _said([c for c in p[1:] if isinstance(c, list)], _PAD)
            if more != "()": x["more"] = _mark([more])
            pls = on(p); cu = [i for c, i in copper.items() if any(l == c or l == "*.Cu" or (l == "F&B.Cu" and c in ("F.Cu", "B.Cu")) for l in pls)]
            kinds = " ".join([p[2] if len(p) > 2 and isinstance(p[2], str) else "smd", *sorted(pls)])
            pads.append([p[1] if len(p) > 1 else "", r4(ax), r4(ay), w, h, pr, p[3] if len(p) > 3 and isinstance(p[3], str) else "rect", net(p), r4(dw[0]) if dw else 0, cu,
                         num(_value(p, "roundrect_rratio", .25)), r4(dw[1]) if len(dw) > 1 and dr[1] == "oval" else 0, padsets.setdefault(kinds, len(padsets))] + ([x] if x else []))
            allp += [(ax + dx, ay + dy) for dx, dy in (rot(w * a, h * b, pr) for a in (-.5, .5) for b in (-.5, .5))]
        for g in f[2:]:
            if not isinstance(g, list) or not g or edge_of(g, place): continue
            k, l = str(g[0]), _value(g, "layer")
            if k in ("fp_line", "fp_rect", "fp_circle", "fp_arc", "fp_poly") and l.endswith("CrtYd"): crt += [place(*p) for p in _shape_pts(g)]
            if (k.startswith("fp_") or k == "property") and MADE.match(l):   # its print, seen from the part itself; what a reference or value says is told as that
                if "hide" in g or _value(g, "hide") == "yes" or "hide" in (e := kid(g, "effects") or []) or _value(e, "hide") == "yes": continue
                own = k == "property" or k == "fp_text" and g[1:2] != ["user"]; at = kid(g, "at")
                art.setdefault(l, []).append(_said([k, *(g[2:] if k == "fp_text" and not own else [c for c in g[1:] if isinstance(c, list)] if own else g[1:])], ("at",)) + (f" {r4(num(at[1]))} {r4(num(at[2]))} {round((num(at[3] if len(at) > 3 and isinstance(at[3], str) else 0) - fr) % 180, 2) % 180}" if at else ""))
            elif k == "zone":   # an area of its own, by the lengths of its sides: its points move with the part
                q = [(num(p[1]), num(p[2])) for p in kids(kid(kid(g, "polygon") or [], "pts") or [], "xy")]; art.setdefault("zone", []).append(_said(g, ("polygon", "net", "net_name")) + " ".join(f"{math.dist(a, b):.3f}" for a, b in zip(q, q[1:] + q[:1])))
            elif k == "model": left("model", _said(g))
            elif k not in ("pad", "at", "layer", "property", "path", "sheetname", "sheetfile", "attr", "dnp", "group", *_FP_SET): left("footprint", _said(g))
        box = _bbox(crt) or _bbox(allp) or [fx - .5, fy - .5, fx + .5, fy + .5]
        fpname = f[1] if len(f) > 1 and isinstance(f[1], str) else ""; attr = kid(f, "attr") or []
        sets = {k: str(num(_value(f, k))) for k in _FP_SET if kid(f, k)}; skip = [a for a in ("exclude_from_bom", "exclude_from_pos_files") if a in attr]
        fps.append({"ref": ref, "val": val, "fp": fpname, "side": side, "at": [r4(fx), r4(fy), fr], "box": [r4(v) for v in box], "pads": pads, "props": fields(f), "dnp": "dnp" in attr or bool(kid(f, "dnp")),
                    **({"art": {l: _mark(ws) for l, ws in art.items()}} if art else {}), **({"set": sets} if sets else {}), **({"skip": skip} if skip else {})})
    ends = [p for o in outline for p in (o if isinstance(o[0], list) else [(o[0] - o[2], o[1] - o[2]), (o[0] + o[2], o[1] + o[2])])]
    eb = _bbox(ends) or _bbox([(t[0], t[1]) for t in tracks] + [(b[0], b[1]) for f in fps for b in (f["box"][:2], f["box"][2:])]) or [0, 0, 100, 100]
    setup = kid(root, "setup") or []
    return {"iv": INDEX, "format": _value(root, "version"), "layers": [{"id": c, "name": d, "kind": k} for c, d, k in layers], "nets": nets, "tracks": tracks, "vias": vias, "zones": zones, "fps": fps,
            "edge": [r4(v) for v in eb], "outline": outline, "padsets": list(padsets), "marks": marks, "thick": num(_value(kid(root, "general"), "thickness")), "stack": _stack(root),
            "setup": {k: _said(kid(setup, k)[1:])[1:-1] for k in _SETUP if kid(setup, k)}, "rest": {k: _mark(ws) for k, ws in rest.items()}}


def _siblings(f, ext):
    s = f.with_suffix(ext)
    return s if s.is_file() else None


def pcb(f, rel=None):
    """A board for the viewer: its index, and its layers drawn by KiCad (cached)."""
    f = Path(f); idx = _steady(lambda: _pcb(f))
    return {**idx, "sch": _beside(rel, f.with_suffix(".kicad_sch").name) if _siblings(f, ".kicad_sch") else None}


def pcb_same(f, rel, have):
    """The small part of pcb()'s answer when the page still holds this very board (have: its sha and INDEX, "sha.iv"), so that the whole index isn't read, packed and sent again. Else None."""
    f = Path(f); pro = _siblings(f, ".kicad_pro"); sha, _, iv = have.partition(".")
    if iv != str(INDEX) or not re.fullmatch(r"[0-9a-f]{24}", sha) or not (CACHE / sha / "pcb.json").is_file() or f.stat().st_size > MAX_FILE or _sha([f] + ([pro] if pro else [])) != sha: return None
    try: os.utime(CACHE / sha)
    except OSError: return None   # its drawings were just cleared away: it is drawn again
    return {"same": True, "sha": sha, "name": f.name, "sch": _beside(rel, f.with_suffix(".kicad_sch").name) if _siblings(f, ".kicad_sch") else None}


def _last(f, ref, what=""): return CACHE / "last" / hashlib.sha256((f"{f}\0{ref or ''}" + (what and "\0" + what)).encode("utf-8", "surrogateescape")).hexdigest()[:24]


def drawn(f, ref, sha, what=""):
    """Remember that the board F (of the branch or revision REF, "" for the file as it is) was last drawn as SHA, for pcb_last. WHAT: "3d" for its 3D model's key, for glb_last."""
    p = _last(f, ref, what)
    try:
        if not p.is_file() or S.text(p, 99) != sha: p.parent.mkdir(parents=True, exist_ok=True); S.write(p, sha)
    except OSError: pass   # only the next opening is slower for it


def pcb_last(f, ref, g, rel, have=""):
    """The board's drawing from before its last save, marked older, to look at while the new one is made. None when the board as it is now is drawn already, or the one before is gone.
    G: the file REF gives for F. have: as in pcb_same, and then the index isn't sent again."""
    g = Path(g); pro = _siblings(g, ".kicad_pro")
    try:
        sha = S.text(_last(f, ref), 99)
        if not re.fullmatch(r"[0-9a-f]{24}", sha) or g.stat().st_size > MAX_FILE or (CACHE / _sha([g] + ([pro] if pro else [])) / "pcb.json").is_file(): return None
        idx = json.loads(S.text(CACHE / sha / "pcb.json")); os.utime(CACHE / sha)
    except (OSError, ValueError): return None
    if idx.get("iv") != INDEX: return None
    if have == f"{sha}.{INDEX}": idx = {"same": True, "sha": sha}
    return {**idx, "name": g.name, "older": True, "sch": _beside(rel, g.with_suffix(".kicad_sch").name) if _siblings(g, ".kicad_sch") else None}


_NEAR = re.compile(r"\$\{(?:VCS\w*|FILEPATH|PROJECTPATH|KIPRJMOD)\}", re.I)   # what a board's text can say about the folder it is in
_LAYERS = re.compile(r"^(\t|  )\(layers\s*$.*?^\1\)", re.M | re.S)


@contextlib.contextmanager
def _in_memory(f, words, tmp):
    """(the board KiCad is to draw, the folder its drawings go in): a copy of F, whose text is WORDS, in memory while it is drawn. KiCad saves a .kicad_prl beside each board
    it opens and waits for the disk twice, and waits again with each drawing: seconds when others are writing. F itself and TMP where there is no room, or its text names its folder."""
    pro = _siblings(f, ".kicad_pro"); said = re.sub(r'\(model\s+"[^"]*"', "", words) + (S.text(pro) if pro else ""); ram = None
    try:
        if not _NEAR.search(said) and shutil.disk_usage(SHM).free > 1 << 30:
            ram = _ram("hive-flat-"); g = Path(ram.name) / f.name
            for x in (f, pro, _siblings(f, ".kicad_prl")):
                if x: (g.parent / x.name).write_bytes(S.data(x))
    except OSError:
        if ram: ram.cleanup()
        ram = None
    if not ram: yield f, tmp; return
    with ram: yield g, g.parent


def _draw_layers(board, out, names, job):
    AHEAD.job = job   # this runs in a thread of its own
    return _run(["pcb", "export", "svg", "--mode-multi", "-l", ",".join(names), "--page-size-mode", "1", "--exclude-drawing-sheet", "--drill-shape-opt", "0", "-o", str(out), str(board)], out)


def _index(words):
    """(the names of all the layers of the board whose text is WORDS, its pcb_index). A big board is read by a program of its own: in the page's process a 20 MB one took 300 MB,
    which pushed the rest of it into swap, and every other answer waited seconds while that came back."""
    if len(words) > SMALL:
        try:
            with _ram("hive-index-") as d:
                board, out = Path(d) / "board", Path(d) / "index.json"; board.write_text(words, encoding="utf-8")
                if not _job([sys.executable, "-I", __file__, "index", str(board), str(out)], 60, Path(d)).returncode: names, idx = json.loads(S.text(out, root=d)); return names, idx
        except (TooBig, subprocess.SubprocessError, ValueError, TypeError, OSError): pass   # read here, then
    root = sexpr(words)
    if not root or root[0] != "kicad_pcb": raise ValueError("this isn't a KiCad board")
    return [n for _, n, _ in _pcb_layers(root)], pcb_index(root)


def _pcb(f):
    if f.stat().st_size > MAX_FILE: raise ValueError("the board file is too big to show")
    pro = _siblings(f, ".kicad_pro")
    sha = _sha([f] + ([pro] if pro else []))
    d = CACHE / sha; ix = d / "pcb.json"
    with _lock(sha):
        if ix.is_file():
            os.utime(d); idx = json.loads(S.text(ix))
            if idx.get("iv") == INDEX: return idx
            fresh = _index(S.text(f))[1]; b, e = idx["box"], fresh["edge"]   # kept by an older reader of the file: its drawings are still good if the whole board is in them
            if b[0] <= e[0] and b[1] <= e[1] and b[0] + b[2] >= e[2] and b[1] + b[3] >= e[3]:
                idx.update(fresh); _new(ix, json.dumps(idx, separators=(",", ":"))); return idx
        words = S.text(f); _look(f)
        tmp = d.with_name(sha + ".tmp"); shutil.rmtree(tmp, ignore_errors=True); tmp.mkdir(parents=True)
        with _in_memory(f, words, tmp) as (board, out), concurrent.futures.ThreadPoolExecutor(1) as side:
            head = _LAYERS.search(words) if words.startswith("(kicad_pcb") else None   # the layers are named near the top: KiCad draws while the rest is read here
            names = [n for _, n, _ in _pcb_layers(["", sexpr(head[0])])] if head else []; job = getattr(AHEAD, "job", None)
            early = side.submit(_draw_layers, board, out, names, job) if names else None
            whole, idx = _index(words)
            x0, y0, x1, y1 = idx["edge"]; m = max(1.0, 0.04 * max(x1 - x0, y1 - y0))
            box = (r4(x0 - m), r4(y0 - m), r4(x1 - x0 + 2 * m), r4(y1 - y0 + 2 * m))
            p = early.result() if early else None
            if names != whole: p = side.submit(_draw_layers, board, out, whole, job).result()
            made = {}
            for line in p.stdout.splitlines():
                m2 = re.match(r"Plotted to '(.*)'", line.strip())
                if m2:
                    at = out / Path(m2[1]).name; made[at.stem.rsplit("-", 1)[-1]] = at
            layers = []
            for L in idx["layers"]:
                src = made.get(L["name"].replace(".", "_")) or made.get(L["id"].replace(".", "_"))
                if not src or not src.is_file(): continue
                t = S.text(src, root=out)
                if "<path" not in t and "<circle" not in t and "<polyline" not in t and "<text" not in t: continue
                key = re.sub(r"[^A-Za-z0-9_]", "_", L["id"]) + ".svg"
                _boxed_svg(src, tmp / key, box); src.unlink()
                layers.append({**L, "file": key, "on": L["id"] in SHOW})
        for x in tmp.glob("*"):
            if x.suffix == ".svg" and x.name not in {l["file"] for l in layers}: x.unlink()
        if _sha([f] + ([pro] if pro else [])) != sha: shutil.rmtree(tmp, ignore_errors=True); raise Changed()
        if not layers and made and p.returncode == 0: raise RuntimeError("this board is empty so far: no parts, no tracks and no outline")
        if not layers: raise RuntimeError("KiCad drew nothing: " + (p.stderr or p.stdout)[-300:])
        idx.update({"v": VERSION, "kind": "pcb", "sha": sha, "name": f.name, "box": list(box), "layers_drawn": layers})
        _new(tmp / "pcb.json", json.dumps(idx, separators=(",", ":")))
        shutil.rmtree(d, ignore_errors=True); tmp.rename(d)
        return idx


def pcb_drc(f):
    """KiCad's design rule check as a list of {sev, type, text, at:[x,y], refs}, cached with the board."""
    f = Path(f); sha = _sha([f] + [x for x in (_siblings(f, e) for e in (".kicad_pro", ".kicad_dru")) if x])   # with its own rules, when it has some
    d = CACHE / sha; out = d / "drc2.json"
    with _lock(sha + "drc"):
        if out.is_file(): return json.loads(S.text(out))
        _look(f); d.mkdir(parents=True, exist_ok=True); raw = d / "drc-raw.json"
        _run(["pcb", "drc", "--format", "json", "--severity-all", "--units", "mm", "-o", str(raw), str(f)], d, timeout=300)
        r = _checks(raw, ("violations", "unconnected_items", "schematic_parity"))
        _new(out, json.dumps(r)); raw.unlink(missing_ok=True)
        return r


def _checks(raw, sections, where=lambda sheet, ids: sheet.get("path", "")):
    """KiCad's report as {items, errors, warnings}. WHERE: which sheet a schematic's item is on, from the sheet it is listed under and the ids of what it is about."""
    try: j = json.loads(S.text(raw, root=raw.parent))
    except (OSError, ValueError): raise RuntimeError("KiCad's check gave no report")
    sheets = j.get("sheets") or []; spots = [i["pos"] for s in sheets for v in s.get("violations") or [] for i in v.get("items") or [] if i.get("pos")]
    old = int(num((re.match(r"\d+", str(j.get("kicad_version", ""))) or [0])[0]))
    k = 100 if old < 10 and spots and all(num(p.get(a)) < 12 for p in spots for a in "xy") else 1   # some KiCads before 10 wrote a schematic's places a hundred times too small, all of them
    items = []
    def add(v, its, k, sheet, kind=""):
        pos = next(((num(i["pos"].get("x")) * k, num(i["pos"].get("y")) * k) for i in its if i.get("pos")), None)
        items.append({"sev": v.get("severity", "error"), "type": v.get("type", kind), "text": v.get("description", ""), "at": [r4(pos[0]), r4(pos[1])] if pos else None, "items": [i.get("description", "") for i in its][:4], "sheet": sheet})
    for sec in sections:
        for v in j.get(sec) or []: add(v, v.get("items") or [], 1, "", sec)
    for s in sheets:
        for v in s.get("violations") or []: its = v.get("items") or []; add(v, its, k, where(s, [i.get("uuid") for i in sorted(its, key=lambda i: not i.get("pos"))]))
    order = {"error": 0, "warning": 1, "exclusion": 3}
    items.sort(key=lambda i: order.get(i["sev"], 2))
    return {"items": items, "errors": sum(i["sev"] == "error" for i in items), "warnings": sum(i["sev"] == "warning" for i in items)}


# ---------- schematics ----------
def _sym_xf(at, mirror):
    """Placement of a library point (lib y up) on the sheet: flip y, mirror, then turn."""
    x0, y0, r = at
    def f(px, py):
        x, y = px, -py
        if mirror == "x": y = -y
        elif mirror == "y": x = -x
        x, y = rot(x, y, r)
        return x0 + x, y0 + y
    return f


def _lib_pins(sym_def):
    """A library symbol's pins as {unit: [(number, name, x, y)]}, unit 0 for the ones every unit has."""
    out = {}
    for sub in kids(sym_def, "symbol"):
        m = re.search(r"_(\d+)_(\d+)$", sub[1] if len(sub) > 1 else "")
        unit, style = (int(m[1]), int(m[2])) if m else (0, 1)
        if style > 1: continue
        for p in kids(sub, "pin"):
            x, y, a = xy(p); ln = num((kid(p, "length") or [0, 0])[1])
            ex, ey = x + ln * math.cos(math.radians(a)), y + ln * math.sin(math.radians(a))   # lib y up: the far end, the body side
            out.setdefault(unit, []).append(((kid(p, "number") or [0, ""])[1], (kid(p, "name") or [0, ""])[1], x, y, ex, ey))
    for p in kids(sym_def, "pin"):
        x, y, a = xy(p); out.setdefault(0, []).append(((kid(p, "number") or [0, ""])[1], (kid(p, "name") or [0, ""])[1], x, y, x, y))
    return out


def _lib_box(sym_def, unit):
    pts = []
    for sub in kids(sym_def, "symbol"):
        m = re.search(r"_(\d+)_(\d+)$", sub[1] if len(sub) > 1 else "")
        u, style = (int(m[1]), int(m[2])) if m else (0, 1)
        if style > 1 or u not in (0, unit): continue
        for g in sub:
            if isinstance(g, list) and g and g[0] in ("rectangle", "polyline", "circle", "arc"):
                if g[0] == "circle" and kid(g, "center"):
                    c, r = kid(g, "center"), num((kid(g, "radius") or [0, 0])[1]); pts += [(num(c[1]) - r, num(c[2]) - r), (num(c[1]) + r, num(c[2]) + r)]
                else: pts += _shape_pts(g)
            if isinstance(g, list) and g and g[0] == "pin":
                x, y, a = xy(g); ln = num((kid(g, "length") or [0, 0])[1]); pts += [(x, y), (x + ln * math.cos(math.radians(a)), y + ln * math.sin(math.radians(a)))]
    return pts


class _UF:
    def __init__(self): self.p = {}
    def find(self, a):
        p = self.p.setdefault(a, a)
        while p != self.p.setdefault(p, p): self.p[p] = self.p[self.p[p]]; p = self.p[p]
        self.p[a] = p; return p
    def union(self, a, b): self.p[self.find(a)] = self.find(b)


def _k(x, y): return (round(x * 100), round(y * 100))


def _on_seg(p, a, b):
    """Is grid point p on the wire a-b (between its ends, on its line)?"""
    (px, py), (ax, ay), (bx, by) = p, a, b
    if (px - ax) * (by - ay) != (py - ay) * (bx - ax): return False
    return min(ax, bx) <= px <= max(ax, bx) and min(ay, by) <= py <= max(ay, by)


def _sch_ink(root):
    """The box round everything written or drawn on a sheet by itself (parts' shown fields, notes, lines), [x0, y0, x1, y1] in mm, or None. Parts, wires and
    labels have boxes of their own. A text's length is worked out from its letters, a bit long rather than short."""
    pts = []
    def off(n): e = kid(n, "effects") or []; return "hide" in n or _value(n, "hide") == "yes" or "hide" in e or _value(e, "hide") == "yes"
    def words(n, text, turn=0, flip=False):
        e = kid(n, "effects") or []; size = num((kid(kid(e, "font") or [], "size") or [0, 0, 1.27])[2], 1.27); just = kid(e, "justify") or []
        lines = text.replace("\\n", "\n").split("\n"); w, tall = max(map(len, lines)) * size * .95, len(lines) * size * 1.6; x, y, r = xy(n)
        a, b = (0, w) if "left" in just else (-w, 0) if "right" in just else (-w / 2, w / 2)
        if flip: a, b = min(a, -b), max(b, -a)   # on a turned or mirrored part KiCad may write it the other way
        q = round((r + turn) / 90) % 4
        if q in (2, 3) and not turn: a, b = -b, -a
        pts.extend([(x - tall, y - b), (x + tall, y - a)] if q % 2 else [(x + a, y - tall), (x + b, y + tall)])
    for s in kids(root, "symbol"):
        turn = xy(s)[2]
        for p in kids(s, "property"):
            if len(p) > 2 and isinstance(p[2], str) and p[2].strip() not in ("", "~") and not off(p): words(p, p[2], turn, bool(turn or kid(s, "mirror")))
    for t in kids(root, "text"):
        if len(t) > 1 and isinstance(t[1], str) and not off(t): words(t, t[1])
    for b in kids(root, "text_box") + kids(root, "image"):
        x, y, _ = xy(b); z = kid(b, "size") or [0, 0, 0]; pts += [(x, y), (x + num(z[1]), y + num(z[2]))]
    for k in ("polyline", "rectangle", "circle", "arc"):
        for g in kids(root, k): pts += _shape_pts(g)
    return [r4(v) for v in _bbox(pts)] if pts else None


def sch_sheet_index(root, path_uuid, libs_cache):
    """One sheet's parts, pins, wires and labels in sheet mm; wires grouped by what touches them (KiCad's connectivity on one sheet)."""
    libs = {s[1]: s for s in kids(kid(root, "lib_symbols") or [], "symbol") if len(s) > 1}
    syms, pins, wires, labels, sheets, juncs = [], [], [], [], [], []
    for s in kids(root, "symbol"):
        lib_id = (kid(s, "lib_id") or [0, ""])[1]; at = xy(s); mir = (kid(s, "mirror") or [0, ""])[1]; unit = int(num((kid(s, "unit") or [0, 1])[1], 1))
        ref = prop(s, "Reference")
        for inst in kids(kid(s, "instances") or [], "project"):
            for pth in kids(inst, "path"):
                if pth[1] == path_uuid:
                    ref = (kid(pth, "reference") or [0, ref])[1]; unit = int(num((kid(pth, "unit") or [0, unit])[1], unit))
        d = libs.get(lib_id) or libs.get(lib_id.split(":")[-1])
        xf = _sym_xf(at, mir); power = ref.startswith("#")
        my = []
        if d is not None:
            lp = _lib_pins(d)
            for num_, name, x, y, ex, ey in lp.get(0, []) + lp.get(unit, []):
                sx, sy = xf(x, y); bx, by = xf(ex, ey)
                my.append([num_, name, r4(sx), r4(sy), r4(bx), r4(by)])
            bpts = [xf(x, y) for x, y in _lib_box(d, unit)]
        else: bpts = []
        box = _bbox(bpts) or [at[0] - 1, at[1] - 1, at[0] + 1, at[1] + 1]
        syms.append({"ref": ref, "val": prop(s, "Value"), "lib": lib_id, "fp": prop(s, "Footprint"), "unit": unit, "power": power, "at": [r4(at[0]), r4(at[1]), at[2]], "box": [r4(v) for v in box],
                     "pins": my, "dnp": (kid(s, "dnp") or [0, "no"])[1] == "yes", "props": fields(s)})
    for w in kids(root, "wire") + kids(root, "bus"):
        pts = [(num(p[1]), num(p[2])) for p in kids(kid(w, "pts") or [], "xy")]
        for a, b in zip(pts, pts[1:]): wires.append([r4(a[0]), r4(a[1]), r4(b[0]), r4(b[1]), 1 if w[0] == "bus" else 0])
    for j in kids(root, "junction"): x, y, _ = xy(j); juncs.append((x, y))
    for kind in ("label", "global_label", "hierarchical_label"):
        for L in kids(root, kind):
            x, y, r = xy(L); labels.append({"name": L[1] if len(L) > 1 else "", "kind": kind.split("_")[0], "at": [r4(x), r4(y), r]})
    for sh in kids(root, "sheet"):
        x, y, _ = xy(sh); sz = kid(sh, "size") or [0, 0, 0]
        uuid = (kid(sh, "uuid") or [0, ""])[1]
        sheets.append({"name": prop(sh, "Sheetname") or prop(sh, "Sheet name"), "file": prop(sh, "Sheetfile") or prop(sh, "Sheet file"), "path": path_uuid + "/" + uuid,
                       "box": [r4(x), r4(y), r4(x + num(sz[1])), r4(y + num(sz[2]))], "pins": [[p[1], r4(xy(p)[0]), r4(xy(p)[1])] for p in kids(sh, "pin")]})
    # connectivity: wire ends meet ends, junctions and pins; an end on another wire's middle joins it, as in KiCad
    uf = _UF(); ends = []
    for i, (x0, y0, x1, y1, _) in enumerate(wires):
        a, b = _k(x0, y0), _k(x1, y1); uf.union(("w", i), a); uf.union(("w", i), b); ends += [a, b]
    seg = [(_k(w[0], w[1]), _k(w[2], w[3])) for w in wires]
    points = set(ends) | {_k(*j) for j in juncs} | {_k(*p[2:4]) for s in syms for p in s["pins"]} | {_k(*L["at"][:2]) for L in labels} | {_k(p[1], p[2]) for sh in sheets for p in sh["pins"]}
    for p in points:
        for i, (a, b) in enumerate(seg):
            if p != a and p != b and _on_seg(p, a, b): uf.union(("w", i), p)
    group = lambda x, y: uf.find(_k(x, y))
    gid, out_w = {}, []
    for i, w in enumerate(wires): out_w.append(w + [gid.setdefault(uf.find(("w", i)), len(gid))])
    for s in syms:
        for p in s["pins"]:
            g = uf.find(_k(p[2], p[3])); p.append(gid.setdefault(g, len(gid)))
    for L in labels: L["g"] = gid.setdefault(group(*L["at"][:2]), len(gid))
    for sh in sheets:
        for p in sh["pins"]: p.append(gid.setdefault(group(p[1], p[2]), len(gid)))
    return {"syms": syms, "wires": out_w, "labels": labels, "sheets": sheets, "juncs": [[r4(x), r4(y)] for x, y in juncs], "groups": len(gid)}


def _netlist(f, d):
    raw = d / "net.net"
    p = _run(["sch", "export", "netlist", "--format", "kicadsexpr", "-o", str(raw), str(f)], d)
    if not raw.is_file(): return {}, []
    n = sexpr(S.text(raw, root=d)); raw.unlink()
    def v(node, key, dflt=""):   # a field's value; an empty field such as (title) has none
        k = kid(node or [], key)
        return k[1] if k and len(k) > 1 else dflt
    nets = {}
    for net in kids(kid(n, "nets") or [], "net"):
        name = v(net, "name")
        for node in kids(net, "node"): nets[(v(node, "ref"), v(node, "pin"))] = name
    sheets = [{"num": v(s, "number"), "name": v(s, "name", "/"), "tstamps": v(s, "tstamps", "/"),
               "title": v(kid(s, "title_block"), "title"), "source": v(kid(s, "title_block"), "source")} for s in kids(kid(n, "design") or [], "sheet")]
    return nets, sheets


def sch(f, rel=None):
    """A schematic for the viewer: every sheet drawn by KiCad (cached), with each sheet's parts, pins, wires, labels and nets."""
    f = Path(f); idx = _steady(lambda: _sch(f))
    return {**idx, "pcb": sch_board(f, rel)}


def sch_board(f, rel):
    """The path of the board beside a schematic, None when there is none."""
    return _beside(rel, f.with_suffix(".kicad_pcb").name) if _siblings(f, ".kicad_pcb") else None


SHEETS = 200   # sheets of one design shown


def _sch_files(f):
    """The files a schematic's drawing depends on: its own, every sheet it is made of wherever that is, and its project."""
    d = f.parent; files = sorted({Path(os.path.normpath(d / n)) for n in S.sheets_of(f)}) + [f.with_suffix(".kicad_pro")]
    return [f] + [x for x in files if x != f and S.ok(x) and x.stat().st_size <= MAX_FILE]


def _sheet_tree(f, root):
    """The sheets of the schematic F, as [{name, path, file, page, why}] (its first one, then what each names, depth first), and {file: what is in it}.
    path: the ids down to it. why: for one that can't be shown, the reason."""
    read, out, d = {f.name: root}, [], f.parent
    def load(n):   # what is in a sheet file, or why that can't be shown
        try:
            if (d / n).stat().st_size > MAX_FILE: return "This sheet's file is too big to show."
            r = sexpr(S.text(d / n)); return r if r and r[0] == "kicad_sch" else "This sheet's file isn't a KiCad schematic."
        except FileNotFoundError: return f"This sheet's file is missing: {n}"
        except OSError: return f"This sheet's file can't be opened here: {n}"
    def add(n, path, name, page, over):
        if n not in read: read[n] = load(n)
        r = read[n]; why = f"This sheet holds itself: {n}" if n in over else r if isinstance(r, str) else ""
        out.append({"name": name, "path": path, "file": n, "page": page, "why": why, "self": n in over})
        for sh in kids(r, "sheet") if not why else ():
            if len(out) >= 4 * SHEETS: return
            fn = prop(sh, "Sheetfile") or prop(sh, "Sheet file"); own = path + "/" + _value(sh, "uuid")
            pages = [_value(p, "page") for i in kids(kid(sh, "instances") or [], "project") for p in kids(i, "path") if p[1:2] == [path]]
            add(S.sheet_at(n, fn), own, prop(sh, "Sheetname") or prop(sh, "Sheet name") or fn, pages[0] if pages else "", over | {n})
    add(f.name, "/" + _value(root, "uuid"), "Root", "", frozenset()); return out, read


def _sch(f):
    if f.stat().st_size > MAX_FILE: raise ValueError("the schematic file is too big to show")
    sha = _sha(_sch_files(f))
    d = CACHE / sha; ix = d / "sch2.json"
    with _lock(sha):
        if ix.is_file():
            os.utime(d); idx = json.loads(S.text(ix))
            if any("ink" not in s for s in idx["sheets"]):   # drawn before 2026-12-28: the drawings stay, only the box of the writing is added
                at = {o["path"]: o for o in _sheet_tree(f, sexpr(S.text(f)))[0]}; read = {}
                for s in idx["sheets"]:
                    if s["file"] and s["path"] in at and s["src"] not in read: read[s["src"]] = _sch_ink(sexpr(S.text(f.parent / s["src"])))
                    s["ink"] = read.get(s["src"]) if s["file"] else None
                _new(ix, json.dumps(idx, separators=(",", ":")))
            return idx
        root = sexpr(S.text(f))
        if not root or root[0] != "kicad_sch": raise ValueError("this isn't a KiCad schematic")
        _look(f)
        tmp = d.with_name(sha + ".tmp"); shutil.rmtree(tmp, ignore_errors=True); tmp.mkdir(parents=True)
        p = _run(["sch", "export", "svg", "-o", str(tmp), str(f)], tmp)
        plotted = [tmp / Path(m[1]).name for m in (re.match(r"Plotted to '(.*)'", l.strip()) for l in p.stdout.splitlines()) if m]
        nets, nsheets = _netlist(f, tmp)
        order, parsed = _sheet_tree(f, root); top = order[0]["path"]
        # in the order of KiCad's page numbers, which is its netlist's; by names, where the two don't list the same sheets
        by = {(o["path"][len(top):] + "/"): o for o in order}
        if len(nsheets) == len(order) == len(by) and all(s["tstamps"] in by for s in nsheets): order = [dict(by[s["tstamps"]], title=s["title"], hier=s["name"]) for s in nsheets]
        drawn = [o for o in order if not o["self"]]   # KiCad stops at a sheet inside itself
        if len(plotted) == len(drawn): of = {o["path"]: q for o, q in zip(drawn, plotted)}
        else:   # a file is called by the names down to its sheet
            names = {o["path"]: o["name"] for o in order}; at = {q.name: q for q in plotted}
            call = lambda path: "-".join([f.stem, *(names[path[:i]].replace("/", "_") for i in range(len(top) + 1, len(path) + 1) if path[:i] in names and (i == len(path) or path[i] == "/"))]) + ".svg"
            of = {o["path"]: at[c] for o in drawn if (c := call(o["path"])) in at}
        last = {q: path for path, q in of.items()}   # two sheets of one name are drawn into one file, the second over the first
        sheets, libs, blank = [], {}, {"syms": [], "wires": [], "labels": [], "sheets": [], "juncs": [], "groups": 0, "gnet": []}
        for i, o in enumerate(order[:SHEETS]):
            src = of.get(o["path"]); why = o["why"] or ("" if src and src.is_file() else "KiCad didn't draw this sheet.") or ("" if last[src] == o["path"] else f"Two sheets here are called {o['name']}. KiCad draws only one of them.")
            head = {"name": o["name"], "title": o.get("title", ""), "hier": o.get("hier", ""), "src": o["file"], "path": o["path"]}
            if why: sheets.append({**head, "file": "", "why": why, "box": [0, 0, 297, 210], "ink": None, **blank}); continue
            t = S.text(src, root=tmp); m = re.search(r'viewBox="([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)"', t)
            box = [float(v) for v in m.groups()] if m else [0, 0, 297, 210]
            key = f"sheet{i + 1}.svg"; _boxed_svg(src, tmp / key, box)
            si = sch_sheet_index(parsed[o["file"]], o["path"], libs)
            for s in si["syms"]:
                for pn in s["pins"]: pn.append(nets.get((s["ref"], pn[0]), ""))
            gname = {}
            for s in si["syms"]:
                for pn in s["pins"]:
                    if pn[7]: gname.setdefault(pn[6], pn[7])
            si["gnet"] = [gname.get(g, "") for g in range(si["groups"])]
            for L in si["labels"]:
                if not si["gnet"][L["g"]]: si["gnet"][L["g"]] = L["name"]
            sheets.append({**head, "file": key, "box": box, "ink": _sch_ink(parsed[o["file"]]), **si})
        for x in tmp.glob("*.svg"):
            if x.name not in {s["file"] for s in sheets}: x.unlink()
        if _sha(_sch_files(f)) != sha: shutil.rmtree(tmp, ignore_errors=True); raise Changed()
        if not any(s["file"] for s in sheets): raise RuntimeError("KiCad drew nothing: " + (p.stderr or p.stdout)[-300:])
        idx = {"v": VERSION, "kind": "sch", "sha": sha, "name": f.name, "sheets": sheets, **({"more": len(order) - SHEETS} if len(order) > SHEETS else {})}
        _new(tmp / "sch2.json", json.dumps(idx, separators=(",", ":")))
        shutil.rmtree(d, ignore_errors=True); tmp.rename(d)
        return idx


def sch_erc(f):
    f = Path(f); sha = _sha(_sch_files(f))
    d = CACHE / sha; out = d / "erc2.json"
    with _lock(sha + "erc"):
        if out.is_file(): return json.loads(S.text(out))
        _look(f); d.mkdir(parents=True, exist_ok=True); raw = d / "erc-raw.json"
        _run(["sch", "erc", "--format", "json", "--severity-all", "--units", "mm", "-o", str(raw), str(f)], d, timeout=300)
        order, _ = _sheet_tree(f, sexpr(S.text(f))); has, at = {}, {o["path"]: o["file"] for o in order if not o["why"]}; names = {}
        for o in order: names[o["path"]] = names.get(o["path"].rpartition("/")[0], "") + ("" if o is order[0] else o["name"]) + "/"
        for n in set(at.values()): has[n] = set(re.findall(r'\(uuid "?([0-9a-fA-F-]{36})', S.text(f.parent / n)))
        def where(s, ids):   # KiCad lists a loose wire or label of any sheet under the first one: its id says which file it is in
            path = str(s.get("uuid_path") or next((p for p, n in names.items() if n == s.get("path")), "")).rstrip("/") or order[0]["path"]
            for u in ids:
                if u and u not in has.get(at.get(path), ()):
                    for p, n in at.items():
                        if u in has[n]: return p
                elif u: return path
            return path
        r = _checks(raw, (), where); _new(out, json.dumps(r)); raw.unlink(missing_ok=True)
        return r


# ---------- 3D ----------
MODEL3D = (".step", ".stp", ".iges", ".igs", ".brep", ".stl", ".wrl", ".vrml", ".glb", ".3mf", ".obj")
STEP2GLB = Path(__file__).with_name("step2glb.mjs")
MESH2GLB = Path(__file__).with_name("mesh2glb.py")   # 3MF and OBJ
GLBMERGE = Path(__file__).with_name("glbmerge.py")
KELVINGLB = Path(__file__).with_name("kelvin_glb.py")   # a board
def _kelvin_here(top=None):
    """The Kelvin to use: 0.3.4 where it is, as 0.2.3 takes ten times as long over a big copper pour. pcb-flow keeps 0.2.3 in kelvin/ for its own use."""
    ps = [(top or Path.home() / "tools" / "hive-tools") / d / "bin" / "kelvin" for d in ("kelvin-0.3.4", "kelvin")]; return next((p for p in ps if os.access(p, os.X_OK)), ps[-1])
KELVIN = Path(os.environ.get("HIVE_KELVIN") or _kelvin_here())   # KiCad rewritten in Rust: draws a board's copper and print in seconds


READY = """import sys, mmap, time, numpy
with open(sys.argv[1], "rb", 0) as f:
    b = bytearray(1 << 20)
    while f.readinto(b): pass
    m = mmap.mmap(f.fileno(), 0, mmap.MAP_SHARED, mmap.PROT_READ | mmap.PROT_EXEC); m.madvise(22); time.sleep(5)"""   # 22: MADV_POPULATE_READ. What was only read goes out again within a second or two; what a program has mapped stays
def _ready():
    """Has what kelvin_glb.py runs on (Kelvin, and Python's numpy) read back into memory, and held there for 5 s, while a board somebody waits for is still being read. On a busy machine these files are
    out of it seconds after each drawing, and the next one waits for the disk. In DRAW_SLICE only, so that its off switch is this one's too. The drawing doesn't wait for it, and does without."""
    if getattr(AHEAD, "job", None) or not DRAW_SLICE.is_file() or not _quick(): return
    def go():
        try: subprocess.run(_scoped([sys.executable, "-I", "-c", READY, str(KELVIN)], True), capture_output=True, timeout=30)
        except (OSError, subprocess.SubprocessError): pass
    threading.Thread(target=go, daemon=True).start()


def _quick():
    """Whether Kelvin helps KiCad with the boards here (kelvin_glb.py). Not with the sandbox on: a job can't keep the parts it drew for the next board there, and drawing them each time takes as long as KiCad does."""
    return os.access(KELVIN, os.X_OK) and not S.sandboxed()


def _kelvin(g, tmp):
    """The board G drawn into TMP by kelvin_glb.py: what it says of it, or None when it can't do this one, and KiCad is to draw it.
    Its work files are in memory where there is some: Kelvin and KiCad wait for the disk with each file they save, though these are thrown away."""
    try: ram = _ram("hive-kelvin-")
    except OSError: return _kelvin_in(g, tmp, tmp.parent)
    with ram: return _kelvin_in(g, tmp, ram.name)


def _kelvin_in(g, tmp, work):
    try:
        p = _job([sys.executable, "-I", str(KELVINGLB), str(g), str(tmp), "--kicad", kicad_cli(), "--kelvin", str(KELVIN), "--keep", str(CACHE / "parts"), "--work", str(work), "--first", str(tmp.with_name(FIRST))], 300, tmp.parent, True)
        if p.returncode == 0 and S.ok(tmp, tmp.parent): r = json.loads(p.stdout.strip().splitlines()[-1]); return {"missing": r["missing"], "missing_n": r["missing_n"], "by": "kelvin"}
    except (TooBig, subprocess.SubprocessError, ValueError, LookupError, OSError): pass
    tmp.unlink(missing_ok=True)
    for x in tmp.parent.glob(".kelvin-*"): shutil.rmtree(x, ignore_errors=True)   # its own folder, left there when it was ended from outside
    return None


def _merge_prims(tmp):
    """kicad-cli writes one glTF primitive per track, pad and via (96k on the radar board: 96k draw calls a frame, a slow
    viewer). glbmerge.py joins them per mesh and material, same triangles; on any failure the unmerged GLB stays."""
    m = tmp.with_name("model.merge.glb")
    try:
        p = _job([sys.executable, "-I", str(GLBMERGE), str(tmp), str(m)], 300, tmp.parent)
        if p.returncode == 0 and m.is_file() and m.stat().st_size > 20: m.replace(tmp); return json.loads(p.stdout.strip().splitlines()[-1])
    except (TooBig, subprocess.SubprocessError, ValueError, IndexError, OSError): pass
    m.unlink(missing_ok=True); return {}


def _glb_out(f, sha, make):
    """Runs make(tmp_glb) once per hash; returns {key, f, size, ...} for /api/cad/svg?key=..&f=model.glb."""
    d = CACHE / sha; out = d / "model.glb"; meta = d / "model.json"
    with _lock(sha):
        if out.is_file() and meta.is_file():
            os.utime(d); return json.loads(S.text(meta))
        if (d / "toobig").is_file(): raise RuntimeError(TOO_BIG)
        d.mkdir(parents=True, exist_ok=True); tmp = d / "model.tmp.glb"; tmp.unlink(missing_ok=True)
        try: info = make(tmp) or {}
        except TooBig:
            tmp.unlink(missing_ok=True)
            if not getattr(AHEAD, "job", None): _new(d / "toobig", JOB_MEM)   # drawn ahead it had less memory: that says nothing about a real open
            raise RuntimeError(TOO_BIG)   # remembered: not tried again on each open
        if not S.ok(tmp, d) or tmp.stat().st_size < 20: raise RuntimeError("no 3D model came out" + (": " + info.get("err", "") if info.get("err") else ""))
        tmp.rename(out); (d / FIRST).unlink(missing_ok=True)
        r = {"v": VERSION, "kind": "model3d", "key": sha, "f": out.name, "name": f.name, "size": out.stat().st_size, **{k: v for k, v in info.items() if k != "err"}}
        _new(meta, json.dumps(r)); return r


def _model_key(f): return hashlib.sha256((_sha([f]) + ":3d4").encode()).hexdigest()[:24]   # what a 3D file's GLB is kept under
def model_kept(key): return all((CACHE / key / n).is_file() for n in ("model.glb", "model.json"))


def model3d(f):
    """A 3D file (STEP, IGES, BREP, STL, VRML, 3MF, OBJ or GLB) as one cached GLB for the viewer: step2glb.mjs (node + occt-import-js) meshes a solid."""
    f = Path(f)
    if f.suffix.lower() not in MODEL3D: raise ValueError("not a 3D file this viewer reads")
    if f.stat().st_size > MAX_FILE: raise ValueError("the 3D file is too big to show")
    sha = _model_key(f)
    def make(tmp):
        if f.suffix.lower() == ".glb":
            with S.src(f) as a, tmp.open("xb") as b: shutil.copyfileobj(a, b)
            return {}
        node = shutil.which("node") or "/usr/bin/node"
        p = _job([sys.executable, "-I", str(MESH2GLB), str(f), str(tmp)] if f.suffix.lower() in (".3mf", ".obj") else [node, str(STEP2GLB), str(f), str(tmp)], 300, tmp.parent)
        if p.returncode: return {"err": (p.stderr or p.stdout).strip()[-300:]}
        try: return json.loads(p.stdout.strip().splitlines()[-1])
        except (ValueError, IndexError): return {}
    return _glb_out(f, sha, make)


MARKS_MAX = 256 << 10
def marks_of(f): return Path(f).with_name(Path(f).stem + ".marks.json")
def marks3d(f):
    """What a check found wrong on a 3D file, for the pins on it: PART.marks.json beside it (modules/mech/mech/marks.py says what a row holds).
    old: the part was saved again after the check, so a spot may be off. None when there is no such file, or it can't be read."""
    m = marks_of(f)
    try:
        r = json.loads(S.data(m, MARKS_MAX + 1)); rows = r["rows"]
        return {"check": str(r.get("check") or "")[:80], "rows": [x for x in rows if isinstance(x, dict)][:200], "old": Path(f).stat().st_mtime > m.stat().st_mtime + 2} if isinstance(rows, list) else None
    except (OSError, ValueError, KeyError, TypeError, AttributeError, RecursionError): return None


def _missing_models(out):
    """kicad-cli's export log -> (model file names not found, parts drawn without a model). KiCad 10 writes
    "Could not add 3D model for C413." then "File not found: ${KIPRJMOD}/../lib/x.3dshapes/C0402.wrl"; older ones
    "Could not find/load 3D model ... x.step". Counted in parts, so a board with 396 bare parts says 396, not 0."""
    files = set(re.findall(r"[Ff]ile not found: [^\n]*?([^/\\\s']+\.(?:step|stp|wrl|wrz|iges|igs))\s*$", out, re.M))
    files |= set(re.findall(r"[Cc]ould not (?:find|load) (?:3D )?model[^\n]*?([^/\\\s']+\.(?:step|stp|wrl))", out))
    refs = set(re.findall(r"[Cc]ould not add 3D model for (\S+?)\.?\s*$", out, re.M))
    return sorted(files), len(refs) or len(files)


def _own_models(f):
    """The 3D models a board names by a path from its own folder, as far as they are there: a new one is a new drawing. For a WRL that isn't there, the STEP at its place (pcbbody.py near)."""
    out = set(); f = Path(f).resolve(); top = next((d for d in f.parents if (d / ".git").exists() or re.fullmatch(r"rev-[0-9a-f]{24}", d.name)), f.parent.parent)   # its repo, or the past revision written out
    for p in _by_stat(_NAMED, f, lambda p: _says(p)[1]):
        q = Path(os.path.normpath(f.parent / p))
        if S.waits(q): raise ValueError(f"the 3D model {q.name} is not a plain file, so this board isn't drawn")
        x = B.file(str(q), f, f.parent)
        if x and x.suffix.lower() in (*MODEL3D, ".wrz") and x.resolve().is_relative_to(top) and S.ok(x) and x.stat().st_size <= MAX_FILE: out.add(x)
    return sorted(out)[:400]


_SAYS, _NEEDS, _NAMED, _SHAS, _BLOCKS = {}, {}, {}, {}, {}   # {board: ...}
def _stats(fs): return [(str(p), s.st_size, s.st_mtime_ns, s.st_ctime_ns, s.st_ino) for p in fs for s in [p.stat()]]
def _known(kept, f): return kept.get(f, (0,))[0] == _stats([f])
def _by_stat(kept, of, make, most=1000):
    """MAKE(OF), kept until a file of OF (one, or a list) is saved again: a page asks for a board's key at every look, and a card with its models is 100 MB to read."""
    fs = of if isinstance(of, list) else [of]; now = _stats(fs); had = kept.get(fs[0])
    if had and had[0] == now: return had[1]
    r = make(of)
    if len(kept) > most: kept.clear()
    kept[fs[0]] = now, r; return r


def _shelves(f):
    """Where a part model a board doesn't have may be borrowed from: (KiCad's own models, the project's folder, which files will do). Never the whole home folder."""
    f = Path(f).resolve(); home = Path.home().resolve() / "projects"
    if f.is_relative_to(home) and len(f.relative_to(home).parts) > 1: top = home / f.relative_to(home).parts[0]
    else: top = next((d for d in f.parents if d not in home.parents and ((d / ".git").exists() or re.fullmatch(r"rev-[0-9a-f]{24}", d.name))), f.parent)
    if top in home.parents: top = home.parent / "no-project"   # a board loose in the home folder borrows nothing
    try: models = Path(kicad_cli()).resolve().parent.parent / "share" / "kicad" / "3dmodels"
    except FileNotFoundError: models = Path("/usr/share/kicad/3dmodels")
    def ok(p): return p.resolve().is_relative_to(top) and S.ok(p) and p.stat().st_size <= MAX_FILE
    return models, top, ok


def _says(f):
    """What the board F says of its parts: (the mark of its text, the names of its own models, its parts and where each stands). Kept for the last few boards."""
    def read(p): t = S.text(p); return B.mark(t), set(B.OWN_MODEL.findall(t)), list(B.parts(t))
    return _by_stat(_SAYS, f, read, 8)


_AGAIN, _AGAIN_LOCK, _PUT, PATIENCE = {}, threading.Lock(), {}, 1.0   # {project folder: the search for its models that runs now}; {file in known/: what was last written there}; seconds a page waits for such a search when it has an older list
def _known_at(what): return CACHE / "known" / (hashlib.sha256(str(what).encode("utf-8", "surrogateescape")).hexdigest()[:24] + ".json")
def _rows(x): return [tuple(r) for r in x]   # a file's _stats, back from JSON
def _code(): return _stats([Path(__file__), Path(B.__file__)])   # what these files said before this code changed may not hold


def _keep(what, **d):
    """Write D down for WHAT, for the app that starts next. Not being able to only costs that one the time."""
    try:
        s = json.dumps({"what": str(what), "code": _code(), **d}); p = _known_at(what)
        if _PUT.get(p) == hash(s): return
        p.parent.mkdir(parents=True, exist_ok=True); _new(p, s)
        if len(_PUT) > 2000: _PUT.clear()
        _PUT[p] = hash(s)
    except (OSError, ValueError, TypeError): pass


def _kept(what):
    """What _keep wrote for WHAT with this same code, else {}."""
    try: d = json.loads(S.text(_known_at(what)))
    except (OSError, ValueError): return {}
    return d if isinstance(d, dict) and d.get("what") == str(what) and _rows(d.get("code") or []) == _code() else {}


def _remember(f):
    """Keep what a drawn board's key is made of, so that the app needn't read the whole board again after a restart to find the drawing it has."""
    now = _stats([f]); got = [k.get(f) for k in (_NEEDS, _NAMED, _BLOCKS, _SHAS)]
    if all(g and g[0][:1] == now for g in got): _keep(f, of=now, needs=B.pack_kinds(sorted(got[0][1], key=repr)), named=sorted(got[1][1]), blocks=B.pack_kinds(got[2][1]), sha=got[3])


def _recall(f):
    """Take that back, if the board F is still the file it was. Each part is checked again where it is used, as if it had been read in this process (_by_stat)."""
    d = _kept(f)
    try:
        if not d or (now := _rows(d["of"])) != _stats([f]): return
        new = {"n": set(B.unpack_kinds(d["needs"])), "o": set(d["named"]), "b": B.unpack_kinds(d["blocks"]), "s": (_rows(d["sha"][0]), str(d["sha"][1]))}
    except (LookupError, TypeError, ValueError, OSError): return
    _NAMED[f] = now, new["o"]; _BLOCKS[f] = now, new["b"]; _SHAS[f] = new["s"]; _NEEDS[f] = now, new["n"]


def _again(top):
    """Look for the models under TOP in a program of its own, one at a time for each folder, and keep the list. Returns an Event: it is set when that is over."""
    with _AGAIN_LOCK:
        if top in _AGAIN: return _AGAIN[top]
        over = _AGAIN[top] = threading.Event()
    def go():
        try:
            with _ram("hive-read-") as d:
                out = Path(d) / "read.json"; p = _job([sys.executable, "-I", B.__file__, str(out), "", str(top), ""], 60, Path(d))
                if not p.returncode: files, cut = json.loads(S.text(out, root=d))["shelf"]; B.shelve(top, {k: Path(v) for k, v in files.items()}, cut); _keep_shelf(top)
        except (TooBig, subprocess.SubprocessError, ValueError, LookupError, TypeError, OSError): pass   # the older list does for a minute more, then this is tried again
        finally:
            with _AGAIN_LOCK: _AGAIN.pop(top, None)
            over.set()
    try: threading.Thread(target=go, daemon=True).start()
    except RuntimeError:
        with _AGAIN_LOCK: _AGAIN.pop(top, None)
        over.set()
    return over


def _keep_shelf(top):
    if got := B.shelf_kept(top): _keep(("shelf", top), files={k: str(v) for k, v in got[0].items()}, at=got[1])


def _lend(top):
    """Whether an older list of TOP's models can do for now: the one in memory, or the one from before a restart."""
    if B.shelf_kept(top): return B.shelf_lent(top)
    d = _kept(("shelf", top))
    try: return bool(d) and B.shelf_lent(top, {str(k): Path(v) for k, v in d["files"].items()}, float(d["at"]))
    except (LookupError, TypeError, ValueError, AttributeError): return False


SMALL = 1 << 20   # bytes: a board up to this size is read quicker here than a program starts
def _ahead(f, top):
    """Has a program of its own read the board F, and look for the models under TOP, and through the shared folder, as far as that isn't known. In the page's own process every file looked at waits its turn
    with whatever else the page is doing: with two boards being read, half a second of this took four. What the program can't do is done here, by whoever asks for it."""
    with _lock(f"read {f}"):
        new = not _known(_NEEDS, f) and S.ok(f)
        if new: _recall(f)
        want = new and f.stat().st_size > SMALL and not _known(_NEEDS, f); look, more = B.shelf_old(top), B.spare_old(SPARE)
        if more and not B.pack_spare(SPARE):
            try: B.keep_spare(SPARE, _kept(("spare", SPARE)).get("spare")); more = B.spare_old(SPARE)
            except (LookupError, TypeError, ValueError, AttributeError): pass
        if look and not (want or more):   # a drawn board comes at once, with the older list; a model that is new since shows from the next look on
            over = _again(top)
            over.wait(PATIENCE)
            if B.shelf_old(top) and _lend(top): return   # also when the search failed: not a second time for this page
            over.wait(60)
        look = B.shelf_old(top)
        if not (want or look or more): return
        if want: _ready()
        try:
            with _ram("hive-read-") as d:
                def read(_):
                    out, copy = Path(d) / "read.json", Path(d) / "board"
                    if want: now = _stats([f]); b = S.data(f); copy.write_bytes(b); _begin(f, now, b); del b   # opened here, where the rights to it are checked: the program knows none
                    p = _job([sys.executable, "-I", B.__file__, str(out), str(copy) if want else "", str(top) if look else "", str(SPARE) if more else ""], 60, Path(d))
                    if p.returncode: raise ValueError(p.stderr[-200:])
                    r = json.loads(S.text(out, root=d))
                    if look: files, cut = r["shelf"]; B.shelve(top, {k: Path(v) for k, v in files.items()}, cut); _keep_shelf(top)
                    if more: B.keep_spare(SPARE, r["spare"]); _keep(("spare", SPARE), spare=r["spare"])
                    return B.unpack(r["board"]) if want else None
                if not want: return read(f)
                _by_stat(_SAYS, f, read, 8); _by_stat(_NEEDS, f, lambda p: B.needs(_says(p)[2]))
        except (TooBig, subprocess.SubprocessError, ValueError, LookupError, TypeError, OSError): pass


def _spare(): return B.spare(SPARE, lambda p: p.suffix.lower() in (*MODEL3D, ".wrz") and S.ok(p, SPARE) and p.stat().st_size <= MAX_FILE)


def _glb_sha(f):
    """The hash a board's 3D file is kept under: the board, its project and the part models it brings along, and those it borrows (pcbbody.py)."""
    f = Path(f); pro = _siblings(f, ".kicad_pro"); models, top, ok = _shelves(f); _ahead(f, top)
    fill, more, put = B.stands(_by_stat(_NEEDS, f, lambda p: B.needs(_says(p)[2])), f.resolve(), models, top, ok, _spare())
    files = [f] + ([pro] if pro else []) + _own_models(f); files += [p for p in sorted(more) if p not in files]
    sha = _by_stat(_SHAS, files, _sha); key = lambda how: hashlib.sha256((sha + how + (":drawn2" if fill else "") + "\n".join(put)).encode()).hexdigest()[:24]
    kicad = key(":glb5box" if S.sandboxed() else ":glb5")
    return key(":glb5k1") if _quick() and not model_kept(kicad) else kicad   # a board KiCad has drawn already isn't drawn again


_READ = types.SimpleNamespace(sexpr=sexpr, kid=kid, kids=kids, num=num, _shape_pts=_shape_pts)   # this file's board reader, for pcbbody.py: the dash loads this file without a name in sys.modules
def _filled(f, d, near=None):
    """The board F as the 3D view draws it, in D: itself, or a copy with a stand-in for each part model that is missing. (the board to draw, parts drawn as a plain block).
    NEAR: a folder in memory for that copy, which _save then puts in D. The blocks go in D at once, as the copy names them there."""
    w = d / "drawn"
    if w.is_symlink(): w.unlink()
    shutil.rmtree(w, ignore_errors=True); w.mkdir()
    try: t = S.text(f); m, _, read = _says(f); r = B.fill(t, f.resolve(), *_shelves(f), w, _READ, _spare(), read if B.mark(t) == m else None, near)   # saved in between: read anew
    except (ValueError, IndexError, TypeError, RecursionError, OSError): r = None   # a board this can't read is still one for KiCad
    if not r: shutil.rmtree(w, ignore_errors=True)
    return r or (f, 0)


def _save(g, w):
    """Puts the copy G that _filled made in memory, and its project, in the folder W, while the board is drawn from G: on a busy disk 20 MB took up to 2 s. Returns what waits for its end.
    One that can't be saved isn't there, and pcb_ray draws the board itself."""
    def go():
        for x in (g.with_suffix(".kicad_pro"), g):
            try:
                if x.is_file(): shutil.copyfile(x, w / x.name)
            except OSError: (w / x.name).unlink(missing_ok=True)
    t = threading.Thread(target=go, daemon=True); t.start(); return t.join


def pcb_glb(f):
    """A board in 3D: its parts' 3D models, tracks, pads, silkscreen and mask, cached by hash. By Kelvin and KiCad together where Kelvin is, else by kicad-cli pcb export glb.
    Each part gets the file its board names. A STEP beside a WRL of the same name isn't drawn for it (--subst-models): it often has another origin, and the part would float or sink.
    ray: whether pcb_ray can draw it too."""
    f = Path(f)
    if f.stat().st_size > MAX_FILE: raise ValueError("the board file is too big to show")
    sha = _glb_sha(f)
    def make(tmp):
        _look(f)
        try: ram = _ram("hive-drawn-") if _quick() else None   # a job in the sandbox sees none of it
        except OSError: ram = None
        if not ram: return drawn(tmp, *_filled(f, tmp.parent))
        with ram:
            g, blocks = _filled(f, tmp.parent, Path(ram.name)); saved = _save(g, tmp.parent / "drawn") if g != f else lambda: None
            try: return drawn(tmp, g, blocks)
            finally: saved()
    def drawn(tmp, g, blocks):
        r = _quick() and _kelvin(g, tmp)
        if r: return {**r, "blocks": blocks}
        p = _run(["pcb", "export", "glb", "--include-tracks", "--include-pads", "--include-zones", "--include-silkscreen", "--include-soldermask",
                  "--force", "-o", str(tmp), str(g)], tmp.parent, timeout=420)
        missing, n = _missing_models(p.stdout + p.stderr)
        return {"missing": missing[:40], "missing_n": n, "blocks": blocks, **_merge_prims(tmp)} if p.returncode == 0 else {"err": (p.stderr or p.stdout).strip()[-300:]}
    r = {**_glb_out(f, sha, make), "ray": ray_here()}; own = _by_stat(_BLOCKS, f, lambda p: B.own_blocks(_says(p)[2])); _remember(f)
    return {**r, "blocks": r.get("blocks", 0) + B.plain(own, f.resolve(), *_shelves(f), _spare())} if own else r   # counted here and not kept with the drawing, so a board drawn before says it too


@_aside()
def glb_first(f):
    """The board F in 3D as soon as there is something to see: whole when it is made already or comes in quickly, else without its copper, marked older and part, while pcb_glb draws on.
    The whole one is what the page asks for next. Its error comes then too, over what there is to see."""
    f = Path(f)
    if f.stat().st_size > MAX_FILE or not _quick() or model_kept(sha := _glb_sha(f)): return pcb_glb(f)
    got, there = [], threading.Event(); d = CACHE / sha
    def draw():
        try: got.append((pcb_glb(f), None))
        except Exception as e: got.append((None, e))
        finally: there.set()
    threading.Thread(target=draw, daemon=True).start()
    while not there.wait(.05):
        try:
            if S.ok(p := d / FIRST, d): return {"v": VERSION, "kind": "model3d", "key": sha, "f": FIRST, "name": f.name, "size": p.stat().st_size, "ray": False, "older": True, "part": True}
        except OSError: pass   # the whole one took its place just now
    r, e = got[0]
    if e: raise e
    return r


def glb_last(f, ref, g=None):
    """The board's 3D model from before its last save, marked older, to look at while the new one is made, as pcb_last does for the flat board. None when the board as it is now has its model, or the one before is gone.
    G: the file REF gives for F. Without it, that model's key alone. ray: never, since the tracer draws the board as it is now. look: whether it has a Real look, for real_last."""
    try:
        key = S.text(_last(f, ref, "3d"), 99)
        if not re.fullmatch(r"[0-9a-f]{24}", key) or not model_kept(key): return None
        if g is None: return key
        if Path(g).stat().st_size > MAX_FILE or model_kept(_glb_sha(g)): return None
        os.utime(CACHE / key); return {**json.loads(S.text(CACHE / key / "model.json")), "ray": False, "older": True, "look": (CACHE / key / (REAL + ".json")).is_file()}
    except (OSError, ValueError): return None


def ray_here(): return R.here() and not S.sandboxed()   # a box has no graphics card


REAL = "real2"   # raised when pcbreal.py draws differently: a browser keeps the pictures by name
def pcb_real(f):
    """What the 3D view's Real look draws a board with (pcbreal.py): a picture of each face, the board's colours and its solder joints, kept beside its model.glb.
    ray: whether pcb_ray can draw it too."""
    f = Path(f)
    def make():
        sha = pcb_glb(f)["key"]; d = CACHE / sha; meta = d / (REAL + ".json")
        with _lock(sha + ":real"):
            if meta.is_file(): os.utime(d); return json.loads(S.text(meta))
            _look(f)
            p = _job([sys.executable, "-I", str(Path(__file__).with_name("pcbreal.py")), kicad_cli(), str(f), str(d), REAL], 240, d)
            if p.returncode: raise RuntimeError("the real look didn't come out: " + (p.stderr or p.stdout).strip()[-300:])
            if _glb_sha(f) != sha: raise Changed()
            r = {"v": VERSION, "kind": "real", "key": sha, **json.loads(p.stdout)}
            _new(meta, json.dumps(r)); return r
    return {**_steady(make), "ray": ray_here()}


def real_last(f, ref, key):
    """The Real look of the model glb_last gave as KEY, as far as it was made while that was the newest: it can't be made any more."""
    if key != glb_last(f, ref): raise RuntimeError("this board was saved again")
    try: os.utime(CACHE / key); return {**json.loads(S.text(CACHE / key / (REAL + ".json"))), "ray": False}
    except (OSError, ValueError): raise RuntimeError("the last model has no Real look") from None


def pcb_ray(f, key, who, view, step):
    """The board as its Real look shows it, ray-traced from where the 3D view of the page WHO rests: {f, more}, {busy} while the graphics card is full, or None while it is being drawn (pcbray.py). KEY: the
    model.glb that page shows. VIEW: the picture's width and height, then the eye and what it looks at, in the GLB's axes but in mm and from the board's middle height."""
    f = Path(f); v = [float(x) for x in view.split(",")]
    if len(v) != 8 or not all(abs(x) < 1e5 for x in v) or not all(16 <= x <= 4096 for x in v[:2]) or not re.fullmatch(r"[a-z0-9]{1,20}", who): raise ValueError("bad view")
    if not ray_here(): raise RuntimeError("there is no ray tracer here")
    if _glb_sha(f) != key: raise RuntimeError("this board was saved again")
    drawn = CACHE / key / "drawn" / f.name   # as the 3D view drew it, with its stand-ins
    def shown():
        """That copy, or F where there is none or it can't be made. It names each model by its full path, so it is made again once one of those files is gone: when the project was moved, for one."""
        with _lock(key):
            if not drawn.parent.is_dir() or drawn.parent.is_symlink() or not S.ok(drawn): return f
            return _filled(f, CACHE / key)[0] if B.gone(S.text(drawn), S.text(f)) else drawn
    def start(): _look(f); return _scoped([sys.executable, "-I", R.__file__, str(R.KRBR), kicad_cli(), str(shown()), str(CACHE / key)])
    return R.ask(key, who, [int(v[0]), int(v[1]), *v[2:]], step, start, lambda: _glb_sha(f) == key)


NOTES = Path(os.environ.get("HIVE_CAD_NOTES") or Path.home() / "kb" / "cad-notes")
DOC_RX = re.compile(r"(path:[^\x00]{1,400}|file:[0-9a-f]{12}/[A-Za-z0-9_][A-Za-z0-9_.-]*|file:groups/[A-Za-z0-9_][A-Za-z0-9_-]*/[A-Za-z0-9_][A-Za-z0-9_.-]*)")
VIEWS = ("3d", "board", "sch", "chip", "plot", "page")


def _notes_path(doc):
    if not DOC_RX.fullmatch(doc or "") or ".." in doc: raise ValueError("bad design id")
    return NOTES / (hashlib.sha256(doc.encode()).hexdigest()[:24] + ".json")


def _nums(v, *sizes, exact=False):
    """v as rounded numbers when it is a list of one of these lengths, else None. exact: to seven figures, not to a place after the point."""
    ok = isinstance(v, list) and len(v) in sizes and all(isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) for x in v)
    return [float("%.7g" % x) if exact else round(x, 4) for x in v] if ok else None


def notes_mtime(doc):
    """When a design's comments last changed, so an open viewer can tell that someone answered; 0 without any."""
    try: return _notes_path(doc).stat().st_mtime_ns // 1000
    except (OSError, ValueError): return 0


TICKS = ("have", "soldered")   # what the Parts tab ticks a part as: it is in the drawer, it is on the board


def _ticks(nd):
    """{kind: {ref: what the part was when it was ticked}}, without the kinds nothing is ticked in."""
    t = nd.get("ticks"); return {k: t[k] for k in TICKS if isinstance(t.get(k), dict) and t[k]} if isinstance(t, dict) else {}


def _tick(nd, d):
    """Ticks or unticks parts, {kind, set, lines: [{is, refs}]}. "is" is the page's word for the part (value, footprint, order number), kept
    with the tick so that a part which has become another one since isn't taken for ticked. Unticking takes a ref off whatever it was."""
    kind, lines = d.get("kind"), d.get("lines")
    if kind not in TICKS or not isinstance(d.get("set"), bool) or not isinstance(lines, list) or not lines: raise ValueError("nothing to tick")
    ts = _ticks(nd); now = dict(ts.get(kind) or {})
    for x in lines:
        part, refs = (x.get("is"), x.get("refs")) if isinstance(x, dict) else (None, None)
        if not isinstance(part, str) or len(part) > 400 or not isinstance(refs, list) or not all(isinstance(r, str) and 0 < len(r) <= 60 for r in refs): raise ValueError("that is no line of parts")
        for r in refs:
            if d["set"]: now[r] = part
            else: now.pop(r, None)
    if len(now) > 20000: raise ValueError("too many parts")
    ts[kind] = now; nd["ticks"] = {k: v for k, v in ts.items() if v}
    if not nd["ticks"]: del nd["ticks"]


class EditedMeanwhile(ValueError):
    """An edit of a text somebody else has changed since it was opened."""


def notes_do(d):
    """Comments pinned to parts of a design (the 3D, board and schematic views): list, add, edit, delete, done, reopen, sent (ids), reply;
    and tick, the boxes in its Parts tab (_tick).
    d = {doc: "path:<path from home>", do, ...}. Stored in ~/kb/cad-notes/<hash>.json, never beside the design.
    An edit names in "v" how often the text had been edited when the page opened it: EditedMeanwhile if that isn't so any more, so nobody's words go unseen.
    A comment keeps where its part stood (place: x, y, turn, side), so its pin goes with the part, and "on", the revision it was made on.
    The caller says who replies (by: "" is the person, else an agent's name), "on" and whether it is fixed: dash.py never takes them from a page."""
    import time
    doc = str(d.get("doc") or ""); f = _notes_path(doc); do = d.get("do") or "list"
    NOTES.mkdir(parents=True, exist_ok=True)
    with S.locked(NOTES / ".lock"):
        try: nd = json.loads(S.whole(f) or "{}") if f.is_file() else {}
        except ValueError: nd = None
        if not isinstance(nd, dict) or not isinstance(nd.get("notes", []), list) or not all(isinstance(n, dict) for n in nd.get("notes", [])):   # cut off, or with git's merge marks in it: never taken for "none", or the next comment would write over them all
            raise ValueError(f"the file they are kept in is damaged, so nothing was changed: kb/{NOTES.name}/{f.name}")
        nd.setdefault("doc", doc); nd.setdefault("next", 1 + max((n["id"] for n in nd.get("notes", []) if isinstance(n.get("id"), int)), default=0)); nd.setdefault("notes", [])
        ns = nd["notes"]; by = {n.get("id"): n for n in ns}
        for n in ns:   # kept before comments had a t: its age comes from the local time written then
            if "t" not in n:
                try: n["t"] = int(time.mktime(time.strptime(str(n.get("time")), "%Y-%m-%dT%H:%M:%S")))
                except (ValueError, OverflowError): pass
            # Answered by an agent before Send was ever pressed: it was read, so it counts as sent. Words of the person's written after that are still due.
            r = next(iter(n.get("replies") or []), {})
            if r.get("by") and not n.get("sent") and "sentT" not in n:
                n["sent"] = r.get("time") or n.get("time"); n["sentT"] = r.get("t") or n.get("t")
                if re.fullmatch(r"[A-Za-z0-9_-]{1,40}", r["by"]): n["to"] = r["by"]
        if do == "list": return {"doc": doc, "notes": ns, "ticks": _ticks(nd)}
        now = {"time": time.strftime("%Y-%m-%dT%H:%M:%S"), "t": int(time.time()), **({"on": d["on"]} if isinstance(d.get("on"), dict) else {})}
        words = str(d.get("text") or "").strip()[:4000]
        if do == "add":
            if not words: raise ValueError("empty note")
            v = d.get("view") if d.get("view") in VIEWS else "3d"
            at, area, was = _nums(d.get("at"), 2, 3, exact=v == "plot"), _nums(d.get("area"), 4), d.get("place")
            n = {"id": nd["next"], "view": v, "target": str(d.get("target") or "")[:200], "at": at,
                 "sheet": str(d.get("sheet") or "")[:200], "text": words, "status": "open", **now}
            if area: n["area"] = area
            if isinstance(was, list) and len(was) == 4 and _nums(was[:3], 3): n["place"] = _nums(was[:3], 3) + [str(was[3])[:1]]
            nd["next"] += 1; ns.append(n)
        elif do == "sent":   # the comments Send passed to the chat (notelist.js sendRow): the next Send skips them until edited, answered back or reopened
            ids = d.get("ids") if isinstance(d.get("ids"), list) else []
            if not ids or not all(i in by for i in ids): raise KeyError("no such note")
            to = str(d.get("to") or "")
            for i in ids:
                by[i]["sent"] = now["time"]; by[i]["sentT"] = now["t"]; by[i].pop("to", None)
                if re.fullmatch(r"[A-Za-z0-9_-]{1,40}", to): by[i]["to"] = to
        elif do in ("edit", "delete", "done", "reopen", "reply"):
            n = by.get(d.get("id"))
            if not n: raise KeyError("no such note")
            rs = n.get("replies") or []; r = None
            if d.get("reply") is not None:   # one of its replies, and only the person's own
                r = next((x for x in rs if x.get("id") == d["reply"]), None)
                if not r or do not in ("edit", "delete"): raise KeyError("no such reply")
                if r.get("by"): raise ValueError("that answer isn't yours to change")
            if do in ("edit", "reply") and not words: raise ValueError("empty note")
            if do == "reply":
                if len(rs) >= 200: raise ValueError("that comment has too many replies: start a new one")
                who = str(d.get("by") or "")[:40]
                rs.append({"id": max([x.get("id") or 0 for x in rs], default=0) + 1, "by": who, "text": words, **now, **({"fixed": True} if who and d.get("fixed") else {})})
                n["replies"] = rs
                if not who: n.pop("sent", None); n["status"] = "open"   # the person answered back: due to be sent, and open again
            elif do == "edit":
                x = r or n
                if isinstance(d.get("v"), int) and d["v"] != x.get("v", 0): raise EditedMeanwhile("it was changed while you wrote")
                x["text"] = words; x["v"] = x.get("v", 0) + 1; n.pop("sent", None)
            elif do == "delete" and r:
                rs.remove(r)
                if not rs: n.pop("replies", None)
            elif do == "delete": ns.remove(n)
            else:
                n["status"] = "done" if do == "done" else "open"
                if do == "reopen": n.pop("sent", None)
        elif do == "on":   # the revision of a comment or reply that was kept before git could say (designs.mark_late). A page has no say in it: dash.py drops its "on"
            n = by.get(d.get("id")); x = n if n and d.get("reply") is None else next((r for r in (n or {}).get("replies") or [] if r.get("id") == d["reply"]), None)
            if not x: raise KeyError("no such note")
            if not isinstance(d.get("on"), dict): raise ValueError("no revision given")
            x.setdefault("on", d["on"])
        elif do == "tick": _tick(nd, d)
        else: raise ValueError("unknown action")
        S.write(f, json.dumps(nd, indent=1, ensure_ascii=False) + "\n", linked=True)
        return {"doc": doc, "notes": ns, "ticks": _ticks(nd)}


def notes_take(doc, olds):
    """Starts a design's comments from those kept under older names of it (its copies each had their own once). The old files stay as they are."""
    f = _notes_path(doc); NOTES.mkdir(parents=True, exist_ok=True)
    with S.locked(NOTES / ".lock"):
        if f.is_file(): return
        nd = {"doc": doc, "next": 1, "notes": [], "from": olds}
        for o in olds:
            try: od = json.loads(S.whole(_notes_path(o))); ns = [n for n in od["notes"] if isinstance(n, dict) and isinstance(n.get("id"), int)]
            except (OSError, ValueError, KeyError, TypeError): continue
            for k, v in _ticks(od).items(): nd.setdefault("ticks", {})[k] = {**v, **nd.get("ticks", {}).get(k, {})}
            up = nd["next"] - 1   # the first keep their numbers, which agents may have been told
            for n in ns: nd["notes"].append({**n, "id": n["id"] + up}); nd["next"] = max(nd["next"], n["id"] + up + 1)
        if not nd["notes"] and not nd.get("ticks"): return
        S.write(f, json.dumps(nd, indent=1, ensure_ascii=False) + "\n", linked=True)


def prune(keep_days=30, max_mb=2000):
    """Drop cached drawings nobody opened for keep_days, and the oldest beyond max_mb. Only the folders named by a drawing's hash: the small
    pictures, the read histories and the past revisions beside them are looked after by thumb.py and designs.py."""
    import time
    if not CACHE.is_dir(): return
    ds = sorted((p for p in CACHE.iterdir() if re.fullmatch(r"[0-9a-f]{24}", p.name) and p.is_dir()), key=lambda p: p.stat().st_mtime)
    now, total = time.time(), 0
    sizes = {p: sum(x.stat().st_size for x in p.rglob("*")) for p in ds}
    total = sum(sizes.values())
    for p in ds:
        if now - p.stat().st_mtime > keep_days * 86400 or total > max_mb * 1048576:
            total -= sizes[p]; shutil.rmtree(p, ignore_errors=True)
    for p in CACHE.glob("*/.*.glb.gz.*"):   # a packed model left half written: the app was restarted while packed_model() kept it
        try:
            if now - p.lstat().st_mtime > 3600: p.unlink()
        except OSError: pass
    for p in (*(CACHE / "last").glob("*"), *(CACHE / "known").glob("*")):   # what drawn() and _keep() wrote for a board nobody draws any more
        try:
            if now - p.stat().st_mtime > keep_days * 86400: p.unlink()
        except OSError: pass


if __name__ == "__main__" and sys.argv[1] == "index":   # for _index: cad.py index BOARD OUT
    SMALL = math.inf; Path(sys.argv[3]).write_text(json.dumps(_index(S.text(sys.argv[2])), separators=(",", ":")))
elif __name__ == "__main__":
    import sys, time
    t = time.time()
    a = sys.argv[1]
    r = pcb(a) if a.endswith(".kicad_pcb") else sch(a)
    print(json.dumps({k: (v if not isinstance(v, (list, dict)) else len(v)) for k, v in r.items()}), f"{time.time() - t:.2f}s")
