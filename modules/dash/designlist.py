"""Every design in the project folders, each listed once at its newest version (web/js/views/designs.js, and the Designs part beside a chat).

A project here is a git repo under ~/projects with all its working copies and clones: agents work in copies of their own, so the
folder a person knows can be weeks behind. A folder with no repo is a project too, with the files as they are on disk. For each
design the copies are compared by content, and the newest is the one whose files were last changed: saved in some copy and not
committed yet, committed there, or merged (the remote's main branch as last fetched; origin's, or the one the repo's own main follows).
Which files make a design is read off their names alone (group()): a KiCad board, a CAD model with its drawings, a chip layout, a
folder of simulation results. Trials, tests and scratch copies fold away under the design they belong to. A board in latest/ is the
one exception: it is the design's newest version when it was saved later and the design's own file never held it (_ahead).

Nothing here writes outside the drawing cache, and nothing runs until a page asks. The first look at a big repo reads its history
once (some seconds); after that only new commits are read. designs.py has the revisions of one design.
"""
import ast, collections, hashlib, importlib.util, itertools, json, os, re, shutil, subprocess, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

def _beside(name):
    """A module in this folder. The dash runs isolated (python3 -I), so a plain import doesn't look here."""
    if name not in sys.modules:
        spec = importlib.util.spec_from_file_location(name, Path(__file__).resolve().with_name(name + ".py")); m = sys.modules[name] = importlib.util.module_from_spec(spec)
        try: spec.loader.exec_module(m)
        except BaseException: sys.modules.pop(name, None); raise
    return sys.modules[name]


D, chipfile, simdata, thumb, gerber, warm = (_beside(n) for n in ("designs", "chipfile", "simdata", "thumb", "gerber", "warm"))

PROJECTS = D.HOME / "projects"
KEEP = D.CACHE / "designs"      # what was read of each repo's history
MODEL = (".step", ".stp", ".glb", ".3mf", ".stl", ".obj")   # best first, for the one to open
CHIP = (*chipfile.SUFFIX, ".oas")
OBJECT = re.compile(r"\.(?:c|cc|cpp|cxx|c\+\+|s|asm|ino|rs)\.obj$|(^|/)CMakeFiles/", re.I)   # what a compiler leaves in a build folder: main.c.obj ends like a 3D model and is none
PLOT = (".png", ".svg", ".jpg", ".jpeg", ".webp", ".csv", ".vcd", ".raw")
SPAR = re.compile(r"\.s\d+p$", re.I)
EXTS = (*D.KICAD, *MODEL, *CHIP, *PLOT, ".pdf")
SPEC = [f":(icase,glob)**/*{e}" for e in EXTS] + [":(icase,glob)**/*.s[0-9]p"]
PAPER = (".pdf", ".md", ".docx", ".cir")   # what a project's page lists under Documents (docs); .cir: a simulation's input
SKIP = {"node_modules", "site-packages", "venv", "__pycache__", "vendor", "third_party", "datasheets", "docs", "doc", "web", "app", "static", "assets", "icons", "lib", "libs", "library", "libraries", "footprints", "symbols"}
FOLD = {"test", "tests", "testdata", "fixtures", "fixture", "corpus", "corpora", "examples", "example", "routing", "placement", "trial", "trials", "attempts", "runs", "work", "scratch", "tmp", "temp", "log", "logs", "old",
        "archive", "archived", "backup", "backups", "panel", "templates", "template", "seed", "seeds", "bench", "benchmarks", "golden", "goldens", "variants", "wip"}
STEP = {"wip", "work", "routing", "placement", "trial", "trials", "attempts", "variants"}   # a design with nothing but these is still under way: its newest one stands for it
PLAIN = {"kicad", "pcb", "cad", "hw", "hardware", "board", "boards", "src", "design", "mechanical", "mech", "enclosure", "case", "out", "output", "outputs", "build", "export", "exports", "step", "stl", "3mf", "glb", "parts", "print", "prints",
         "models", "model", "meshes", "assembly", "asm", "gds", "layout", "final", "release", "fab"}   # a folder with such a name doesn't name a design
HARD = re.compile(r"(?:(.+?)/)?(?:harden/)?runs/[^/]+/final/gds")   # where a hardening run leaves a chip's layout (_runs)
SIDE = {"analog", "digital", "top"}   # the sides of a mixed-signal block: each needs the block's name with it
SHORT = re.compile(r".{1,2}|(?:v|r|rev|opt|option|var|variant|version)[-_ ]?\d+(?:[._]\d+)*", re.I)   # one that needs the folder over it
OUT = {"out", "output", "outputs", "build", "export", "exports", "step", "stl", "3mf", "glb", "parts", "print", "prints", "meshes", "assembly", "asm"}
CASED = re.compile(r"(^|[-_ .])(enclosures?|case|housing|chassis|mech|mechanical|cad)([-_ .]|$)", re.I)   # a folder an enclosure is made in, also beside its board
THEIRS = re.compile(r"^3d|3dmodels?$|3dshapes$|^packages", re.I)   # the 3D models of a board's parts
PRINT = {"print", "prints", "stl", "3mf", "sliced"}
SIMS = {"sim", "sims", "simulation", "simulations", "spice", "em", "fea", "cfd", "thermal", "neutronics", "results", "waves"}
MAX_TREES = 200
BIG = 64 << 20          # cad.py's MAX_FILE: it opens nothing bigger
STALE = 14 * 86400      # a copy that differs from the merged version and was left this long is not where the work is: the merged one opens, and the copy is named
RECENT = 3 * 86400      # a copy with work in it this recently is looked through for files git doesn't know yet
LONG = -1e9             # "long ago", for the ages kept in time.monotonic(): that one never goes back when the machine's clock is set
WAIT = 20               # seconds a page waits for a project somebody else's page is having read
TROUBLE = (RuntimeError, OSError, ValueError, subprocess.SubprocessError)   # what one damaged folder or repo can raise
_L = threading.Lock()
_WALK = threading.Lock()   # held for a walk through every folder (families), and never asked for with _L held
_Kind = collections.namedtuple("_Kind", "tag exts spec idx tree new hist")   # which files are read of a repo, and what is kept of them
_FAM, _IDX, _TREE, _NEW, _HIST, _OUT, _LOCKS, _ROOT, _PACK, _WHEN, _READS = {"t": LONG, "v": {}}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}
_DOCS = {}   # docs()'s answers
FILES = _Kind("", EXTS, SPEC, _IDX, _TREE, _NEW, _HIST); PAPERS = _Kind("docs2", PAPER, [f":(icase,glob)**/*{e}" for e in PAPER], {}, {}, {}, {})


# ---------- which files make a design, from their names ----------

def _fold(parts): return any(p.lower() in FOLD or p.startswith((".", "_")) or re.search(r"[-_.](bak|old|backup|orig)$", p.lower()) for p in parts)
def _drawings(parts):   # a kept copy of cad.py's drawing cache: drawings of designs, no designs. A folder "cache" alone can be one (a chip's)
    return any(a.lower() == "cache" and (b == "parts" or len(b) == 24 and not b.strip("0123456789abcdef")) for a, b in zip(parts, parts[1:]))
def _skip(parts): return any(p.lower() in SKIP or p.lower().endswith((".3dshapes", ".pretty", "-backups")) for p in parts) or _drawings(parts)
def _nice(s): return re.sub(r"[_\s]+", " ", s).strip()


def _side(home): return next((p for p in reversed(home.lower().split("/")) if p in SIDE), None)
def _macro(x): return any(p.lower() in ("macro", "macros") for p in x["home"].split("/"))


def group(paths, names=lambda ps: {}):
    """[{kind, name, home, main, files, more, fold}] for a repo's paths. files: what makes a version of it; more: {drawings, pictures, results}
    found beside it; home: the folder it has to itself. fold: a trial, test or scratch copy, listed under `of`, the design around it.
    names(paths) gives {path: the sheet files that schematic names} (_names)."""
    paths = [p for p in paths if not re.search(r"(^|/)(_autosave-|~\$|\.)[^/]*$", p) and not OBJECT.search(p)]
    at = {}
    for p in paths:
        d, _, n = p.rpartition("/"); at.setdefault(d, []).append(n)
    out, boards, there = [], set(), set(paths)
    def sheets(d, s, ns):   # the sheets of the board s, wherever they are in the repo, as designs.py follows them
        def read(ps): at = {q: p for p in ps if (q := D._path(d, p)) in there}; return {at[q]: v for q, v in names(sorted(at)).items()}
        return {q for n in D.S.sheets(s, ns, read) if (q := D._path(d, n)) in there}
    for d, ns in sorted(at.items()):
        parts = d.split("/") if d else []
        if _skip(parts): continue
        pcb = {n[:-10] for n in ns if n.endswith(".kicad_pcb")}; pro = {n[:-10] for n in ns if n.endswith(".kicad_pro")}; sch = {n[:-10] for n in ns if n.endswith(".kicad_sch")}
        stems = pcb | (pro & sch)
        if not stems: continue
        own = pro & stems or stems   # beside a project, a board without one is a copy of it
        for s in sorted(stems):
            fs = {"/".join([*parts, n]) for n in ns if n.endswith(D.KICAD) and n[:-10] == s} | (sheets(d, s, [n for n in ns if n.endswith(D.KICAD)]) if s in own else set())
            home = "/".join(parts[:-1]) if len(parts) > 1 and parts[-1].lower() in PLAIN and len(own) == 1 and parts[-2].lower() not in PLAIN else d
            boards.add(home); named = next((q for q in reversed(parts) if q.lower() not in PLAIN), "")
            out.append({"kind": "board", "name": _nice(named) if s.lower() in PLAIN and named else s, "stem": s, "home": home, "main": "/".join([*parts, s + (".kicad_pcb" if s in pcb else ".kicad_sch")]), "files": sorted(fs),
                        "fold": s not in own or _fold(parts) or _fold([s])})
    real = [x for x in out if not x["fold"]]
    for x in out:   # a board in a folder under another board's own files (kicad/route_finish), or of the same name under its home (latest/): a step on the way to it
        d = x["main"].rpartition("/")[0]
        if any(y is not x and not y["fold"] and (d.startswith(y["main"].rpartition("/")[0] + "/") or (y["home"] and y["stem"] == x["stem"] and d.startswith(y["home"] + "/") and len(d) >= len(y["main"].rpartition("/")[0]) and d != y["main"].rpartition("/")[0] and "/" in y["main"] and y["main"].rpartition("/")[0].rsplit("/", 1)[-1].lower() in PLAIN)) for y in real): x["step"] = True
    for x in out: x["fold"] = x.pop("step", False) or x["fold"]
    own = {h for h in boards if h}
    def under(d):   # the design with a folder of its own around d
        ps = d.split("/")
        return next((("/".join(ps[:i])) for i in range(len(ps), 0, -1) if "/".join(ps[:i]) in own), None)
    cad = {}
    for d, ns in at.items():
        parts = d.split("/") if d else []; ms = [n for n in ns if n.lower().endswith(MODEL)]
        if ms and (h := under(d)): ms = _cased(parts, ms, h, {x["stem"].lower() for x in out if x["home"] == h})
        if not ms or _skip(parts): continue
        i = len(parts)
        while i and parts[i - 1].lower() in OUT: i -= 1
        var = ""   # out/lite, out/r5: one variant of the design whose out folder it is
        if i and i == len(parts) and any(p.lower() in OUT for p in parts[:i]) or (i and i < len(parts) and any(p.lower() in ("out", "output", "outputs") for p in parts[:i])):
            j = min(k for k in range(i) if parts[k].lower() in OUT); var = parts[j + 1] if j + 1 < i else ""; i = j
            while i and parts[i - 1].lower() in OUT: i -= 1
        home = "/".join(parts[:i]); cad.setdefault((home, var), []).extend("/".join([*parts, n]) for n in ms)
    for (home, var), fs in sorted(cad.items()):
        ps = home.split("/") if home else []; k = len(ps)
        while k > 1 and ps[k - 1].lower() in PLAIN: k -= 1
        base = ps[k - 1] if ps else ""; tail = [p for p in ps[k:] if p.lower() in ("enclosure", "case")]
        name = " ".join([_nice(base), *tail]).strip()
        if k > 1 and SHORT.fullmatch(base): name = f"{_nice(ps[k - 2])} {name}"   # enclosure/A, case/v2: the folder over it says what it is
        name = (f"{_nice(var)} {name}" if base.lower() in PLAIN else f"{name}, {_nice(var)}") if var else name
        out.append({"kind": "cad", "name": name, "home": home, "var": var, "main": _main(fs, base), "files": sorted(fs), "fold": _fold(ps) or _fold(var.split("/") if var else [])})
        own.add(home) if home else None
    for d, ns in sorted(at.items()):
        parts = d.split("/") if d else []
        chips = {}
        for n in sorted(ns, key=len):   # top.gds before a packed one of it
            if n.lower().endswith(CHIP) and not _skip(parts): chips.setdefault(re.sub(r"\.(gds|gdsii|gds2|oas)(\.gz)?$", "", n, flags=re.I), []).append(n)
        for s, fs in sorted(chips.items()): out.append({"kind": "chip", "name": s, "home": d, "main": "/".join([*parts, fs[0]]), "files": ["/".join([*parts, n]) for n in fs], "fold": _fold(parts) or _fold([fs[0]])})
    whole = {x["name"] for x in out if x["kind"] == "chip" and not x["fold"] and not _macro(x)}
    for x in out: x["fold"] = x["fold"] or x["kind"] == "chip" and _macro(x) and x["name"] in whole   # top/macros/dac.gds: the copy of a block that the chip around it is built with
    # drawings, pictures and results go with the design whose folder holds them, else a folder of results is a design of its own
    homes = {}
    for x in out:
        if x["home"] not in homes or not x["fold"] and not (x["kind"] == "cad" and homes[x["home"]]["kind"] == "board" and not homes[x["home"]]["fold"]): homes[x["home"]] = x   # beside a board, the papers stay the board's
        x["more"] = {}
    sims = {}
    for d, ns in sorted(at.items()):
        parts = d.split("/") if d else []; low = [p.lower() for p in parts]
        if any(p in ("node_modules", "datasheets", "site-packages", "vendor", "web", "app", "icons", "static", "assets") for p in low) or _skip([p for p in parts if "." in p]): continue
        sim = next((i for i, p in enumerate(low) if p in SIMS), None)
        host = next((homes[h] for h in ("/".join(parts[:i]) for i in range(len(parts), 0, -1)) if h in homes), None)
        for n in ns:
            e = os.path.splitext(n)[1].lower(); p = "/".join([*parts, n])
            res = sim is not None and (e in PLOT or SPAR.search(n)) or SPAR.search(n) or e in (".vcd", ".raw")
            if host and not _skip(parts):
                if res: host["more"].setdefault("results", []).append(p)
                elif e == ".pdf": host["more"].setdefault("drawings", []).append(p)
                elif e in (".png", ".jpg", ".jpeg", ".webp"): host["more"].setdefault("pictures", []).append(p)
            elif res and sim is not None and not _skip(parts):
                k = min(len(parts), sim + 2); sims.setdefault("/".join(parts[:k]), []).append(p)
    for h, fs in sorted(sims.items()):
        ps = h.split("/"); nm = [p for p in ps if p.lower() not in SIMS]
        host = [x for x in out if nm and not x["fold"] and x["kind"] != "sim" and x["name"].lower() == nm[-1].lower()]   # sims/NAME goes with the design of that name
        if host: min(host, key=lambda x: x["kind"] != "board")["more"].setdefault("results", []).extend(fs); continue
        out.append({"kind": "sim", "name": _nice(nm[-1] if nm else ps[-1]), "home": h, "main": _first(fs), "files": sorted(fs), "more": {}, "fold": _fold(ps)})
    top = [x for x in out if not x["fold"]]
    turns = {}
    for x in top:   # out/r3, out/r10: one design's numbered turns, the last one is the design
        if x.get("var") and re.fullmatch(r"(r|v|rev|ver)[-_.]?\d+", x["var"], re.I): turns.setdefault(x["home"], []).append((int(re.search(r"\d+", x["var"])[0]), x))
    for h, xs in turns.items():
        xs.sort(key=lambda r: r[0]); last = xs[-1][1]; last["name"] = last["name"].rsplit(", ", 1)[0]
        for _, x in xs[:-1]: x["fold"] = True; x["of"] = last["main"]
    top = [x for x in top if not x["fold"]]
    for x in out:   # a trial's design: the one with the same name, else the one whose folder it is in
        if x["fold"] and "of" not in x:
            near = [t for t in top if t["home"] and (x["home"] + "/").startswith(t["home"] + "/")]
            same = [t for t in top if t["kind"] == x["kind"] and t["name"] == x["name"]]
            run = x["kind"] == "chip" and HARD.fullmatch(x["home"])
            if run: s = _side(x["home"]); same = [t for t in same if _side(t["home"]) in (None, s)] or ([] if s else same)   # a run of the whole chip isn't one of its digital half, though both carry the chip's name
            if same and (run or x["kind"] == "chip" and _macro(x)): near = []; same = [max(same, key=lambda t: len(os.path.commonpath([t["home"], x["home"]])))]   # the released layout nearest to it, not another block beside it
            o = max(near, key=lambda t: len(t["home"]), default=None) or (same[0] if len(same) == 1 else None)
            if o:
                x["of"] = o["main"]; d = x["main"].rpartition("/")[0]
                x["latest"] = x["kind"] == o["kind"] == "board" and x["stem"] == o["stem"] and d.lower() in (f"{h}/latest".lower() for h in (o["home"], o["main"].rpartition("/")[0]))   # may hold a newer one (_ahead)
            elif run:
                if not run[1] or not _fold(run[1].split("/")): x["way"] = run[1] or x["name"]   # not released yet: the run stands for the chip
            else:
                ps = x["home"].split("/"); i = next((i for i, p in enumerate(ps) if p.lower() in STEP), None)
                while i and ps[i - 1].lower() in PLAIN: i -= 1
                if i and not _fold(ps[:i]): x["way"] = "/".join(ps[:i])
    for x in top:   # files put out for printing, beside the designs they come from (enclosure/print beside enclosure/A): named as what they are
        d = x["main"][len(x["home"]) + 1:].split("/")[:-1]
        if x["kind"] == "cad" and x["home"] and d and all(p.lower() in PRINT or p == x.get("var") for p in d) and any(y["kind"] == "cad" and y["home"].startswith(x["home"] + "/") for y in top):
            x["name"] = f"{_nice(x['home'].rsplit('/', 1)[-1])} print files" + (f", {_nice(x['var'])}" if x.get("var") else "")
    seen = {}
    for x in top: seen.setdefault((x["kind"], x["name"].lower()), []).append(x)
    for xs in seen.values():   # two of one name: say whose, by a folder the others aren't in
        if len(xs) < 2: continue
        w = [[p for p in x["home"].split("/") if p and p.lower() not in PLAIN and p.lower() not in SIMS and _nice(p).lower() != x["name"].lower()] for x in xs]
        n = {}
        for ps in w:
            for p in set(ps): n[p] = n.get(p, 0) + 1
        for x, ps in zip(xs, w):
            q = min((p for p in reversed(ps) if n[p] < len(xs)), key=lambda p: n[p], default=None)
            if not q:
                if x["home"]:   # none that names a design: the folder it is in, or if that one is a gds/ or so, one the others aren't in (release/gds beside gds)
                    fs = x["home"].split("/"); x["in"] = _nice(fs[-1] if fs[-1].lower() not in PLAIN else next((p for p in reversed(fs) if _nice(p).lower() != x["name"].lower() and not any(p in y["home"].split("/") for y in xs if y is not x)), fs[-1]))
                continue
            full = x["home"].split("/"); i = full.index(q)
            if SHORT.fullmatch(q) and i: q = f"{full[i - 1]}/{q}"   # release/tt, not tt
            if x["name"].lower() in q.lower(): x["name"] = _nice(q)
            else: x["in"] = _nice(q)
    return out


def _stem(p): return os.path.splitext(p.rsplit("/", 1)[-1])[0]


def _whole(s, base):
    """How far a model's file name says that it is the whole design: 0 an assembly, 3 no more than a part."""
    s = s.lower(); return 0 if re.search(r"(^|[-_])(assembly|assy|asm|full|all)([-_]|$)", s) else 1 if s == "enclosure" else 2 if s == base.lower() else 3


def _cased(parts, ms, home, stems):
    """The models in a folder inside a board's own (home) that are a design of their own: an enclosure's. The board's own export and its parts' models are not."""
    ps = parts[home.count("/"):]
    if not any(CASED.search(p) for p in ps) or any(THEIRS.search(p) for p in ps): return []
    return [n for n in ms if _stem(n) not in stems]


def _main(fs, base):
    """The model to open first: the whole assembly, else the part named like the design, else the first in the best format."""
    return min(fs, key=lambda p: (_whole(_stem(p), base), MODEL.index(os.path.splitext(p)[1].lower()), p.rsplit("/", 1)[-1].lower()))


def _first(fs): return min(fs, key=lambda p: (not p.lower().endswith((".png", ".svg")), p))


# ---------- a project's copies ----------

def _made(c):
    """Tells a repo from another made later in the same folder: git writes these files when it makes one, and leaves them alone after."""
    for n in ("description", "info/exclude"):
        try: s = os.stat(c / n); return f"{s.st_ino} {s.st_mtime_ns}"
        except OSError: pass
    return ""
def _root(c):
    """What tells that two clones hold one project, whatever each was named or fetched from: their first commits. Asked once a day for each
    clone, and again when another repo is in its folder (_made). When git can't say, its remote's name stands in for ten minutes, or what git said before."""
    f = KEEP / "roots.json"; k = str(c); sure = lambda v: re.fullmatch(r"[0-9a-f]{40,64}( [0-9a-f]{40,64})*", v) is not None; now = time.time()
    with _L:
        if not _ROOT:
            try: _ROOT.update({n: (v, float(t), *made) for n, (v, t, *made) in json.loads(f.read_text()).items() if sure(v)})
            except (OSError, ValueError, AttributeError, TypeError): pass
        was = _ROOT.get(k)
    made = _made(c)
    if was and was[2:] and was[2] != made: was = None   # one kept before this was written down has no third part, and holds for its day
    if was and abs(now - was[1]) < (86400 if sure(was[0]) else 600): return was[0]
    try: v = "" if (c / "shallow").exists() else " ".join(sorted(D._git(c.parent if c.name == ".git" else c, "rev-list", "--max-parents=0", "HEAD", timeout=20, walk=True).decode().split()))
    except TROUBLE: v = ""
    if not v and was and sure(was[0]): v, now = was[0], now - 86400 + 600
    if not v:
        try: m = re.search(r'\[remote "origin"\][^\[]*?url *= *(\S+)', D.small(c / "config", 1 << 20)); v = re.sub(r"^.*?[/@]([^/@]+@)?", "", re.sub(r"(\.git)?/*$", "", m[1])) if m else ""
        except (OSError, ValueError): pass
    v = v or k
    with _L:
        _ROOT[k] = v, now, made
        try: KEEP.mkdir(parents=True, exist_ok=True); tmp = f.with_suffix(f".{os.getpid()}.tmp"); tmp.write_text(json.dumps({n: x for n, x in _ROOT.items() if sure(x[0])})); tmp.replace(f)
        except OSError: pass
    return v


def families(fresh=False):
    """{name: {name, repos: {git folder: [copy, ...]}, trees: {copy: Path}}}: a copy's name is its folder under ~/projects, or FOLDER/COPY one level down.
    repos is empty for a folder that holds no repo, or one that may not be read (designs.git_dir), and for all when git isn't installed.
    A folder whose name may not be shown is passed over."""
    with _L:
        if not fresh and time.monotonic() - _FAM["t"] < 30: return _FAM["v"]
    if not fresh:   # one walk for all who ask at once: whoever waited here takes what the one before read
        with _WALK:
            with _L:
                if time.monotonic() - _FAM["t"] < 30: return _FAM["v"]
            return families(fresh=True)
    began = time.monotonic(); by, plain = {}, {}; common = D.git_dir if shutil.which("git") else lambda d: None
    def subs(p):
        try: return sorted((x for x in os.scandir(p) if not x.name.startswith(".") and D.ALLOWED(("projects", x.name)) and not x.is_symlink() and x.is_dir()), key=lambda x: x.name)
        except OSError: return []
    for d in subs(PROJECTS):
        c = common(d.path)
        if c: by.setdefault(c, {})[d.name] = Path(d.path); continue
        plain[d.name] = Path(d.path)
        for e in subs(d.path):
            c = common(e.path)
            if c: by.setdefault(c, {})[f"{d.name}/{e.name}"] = Path(e.path)
    fams = {}; cs = list(by)
    with ThreadPoolExecutor(4) as ex: roots = dict(zip(cs, ex.map(_root, cs)))
    for c, trees in by.items():
        f = fams.setdefault(roots[c], {"repos": {}, "trees": {}}); f["repos"][c] = list(trees); f["trees"].update(trees)
    v = {n: {"name": n, "repos": {}, "trees": {n: p}} for n, p in plain.items()}
    for f in fams.values():   # called by the folder whose own repo most copies hang on, the shortest name of those
        top = max(f["repos"].items(), key=lambda r: (len(r[1]), not any("/" in n for n in r[1]), -min(map(len, r[1]))))
        own = next((n for n in top[1] if f["trees"][n] / ".git" == top[0]), None) or min(top[1], key=lambda n: ("/" in n, len(n), n))
        f["name"] = own; f["trees"] = {own: f["trees"][own], **f["trees"]}; v[own] = f
    here = {p for f in v.values() for p in f["trees"].values()}
    with _L:
        if began < _FAM.get("began", 0): return v   # a walk that began later is in already: it may know a folder this one passed too soon
        _FAM.update(t=time.monotonic(), v=v, began=began)
        for kept, by_ in ((_IDX, here), (_NEW, here), (_HIST, by), (PAPERS.idx, here), (PAPERS.new, here), (PAPERS.hist, by), (_DOCS, v), (_PACK, by), (_OUT, v), (_READS, v), (_BEHIND, v), (_LEFT, v)):   # nothing is kept for what is gone
            for k in [k for k in kept if k not in by_]: del kept[k]
        for k in [k for k, l in _LOCKS.items() if k not in v and not l.locked()]: del _LOCKS[k]
    return v


_AGAIN = threading.Lock()
def _families_soon():
    """families() as it was last read, however long ago; when that is over 30 s, it is read again beside the question. Walking every folder took a board's
    3D picture 1.2 to 1.7 s before the board itself was read, on each first opening after a quiet half minute (2027-01-01)."""
    with _L: v, old = _FAM["v"], time.monotonic() - _FAM["t"] >= 30
    if v and old and _AGAIN.acquire(blocking=False):
        def again():
            try: families()
            finally: _AGAIN.release()
        try: threading.Thread(target=again, daemon=True).start()
        except RuntimeError: _AGAIN.release()
    return v


def title(name):
    """What a project is called: its folder, without the agent's name a lone clone ends in."""
    return re.sub(r"-a[0-9a-f]{4}$", "", name.rsplit("/", 1)[-1]) or name


def canon(rel, soon=False):
    """(family, path in the repo) of a path from home, or None: the same design in any copy gives the same answer.
    soon: from the folders as last read; only a path that is in none of those waits for them to be read again."""
    ps = str(rel).strip("/").split("/")
    if len(ps) < 3 or ps[0] != "projects": return None
    for read in (_families_soon, families) if soon else (families,):
        fs = read().values()
        for k in (3, 2):
            n = "/".join(ps[1:k]); f = next((f for f in fs if n in f["trees"]), None)
            if f and len(ps) > k: return f, "/".join(ps[k:])
    return None


def _beside_latest(fam, p):
    """The file that latest/NAME is a later or an equal copy of: NAME in the folder around it, or in the design's own one there (kicad/). Any other path stays as it is."""
    d, _, n = p.rpartition("/"); up, _, last = d.rpartition("/")
    if last.lower() != "latest" or not up or not n.endswith(D.KICAD): return p
    for tree in fam["trees"].values():
        if (tree / up / n).is_file(): return f"{up}/{n}"
        try: own = [e.name for e in os.scandir(tree / up) if e.name.lower() in PLAIN and e.is_dir(follow_symlinks=False) and (tree / up / e.name / n).is_file()]
        except OSError: continue
        if own: return f"{up}/{min(own, key=lambda k: (k.lower() != 'kicad', k))}/{n}"
    return p


def _twin(f, repo, was=None):
    """designs.py's BESIDE: the folder in the repo with the other file of the pair that f's board makes with the one of its name in latest/, or None.
    Looked for each time, for a few stats: an answer from before latest/ was there would leave its revisions out of the list.
    was: asked about a latest/ that is in no copy now, for a commit that had one."""
    out = None; home = next((h for h in (D.HOME, D.HOME.resolve()) if f.is_relative_to(h)), None); c = canon(f.relative_to(home).as_posix(), soon=True) if home else None
    if c:
        fam, p = c; root = f.as_posix()[:-len(p) - 1]; d, _, n = p.rpartition("/"); up, _, last = d.rpartition("/")
        for n in dict.fromkeys((f.stem + ".kicad_pcb", n)):   # a sheet of the board's name goes with the board
            q = _beside_latest(fam, f"{d}/{n}")
            if q == f"{d}/{n}": q = next((x for u in (d, up if last.lower() in PLAIN else "") if u for x in (f"{u}/latest/{n}",) if _beside_latest(fam, x) == f"{d}/{n}" and (any((t / x).is_file() for t in fam["trees"].values()) or was and was(Path(root, x)))), q)
            if q != f"{d}/{n}":
                g = Path(root, q).parent; g = g if g.is_relative_to(repo) else g.resolve()
                if g.is_relative_to(repo) and D.ALLOWED(("projects", *q.split("/"))): out = g.relative_to(repo).as_posix(); break
    return out
D.BESIDE = _twin


def doc_of(rel):
    """What a design's comments are kept under: one name for all its copies, so a comment made on one is there on each. The board in latest/ is one of them."""
    c = canon(rel)
    return "path:" + (f"projects/{c[0]['name']}/{_beside_latest(*c)}" if c else str(rel).strip("/"))


def docs_of(rel):
    """Every name its comments may have been kept under before: each copy's own path, and for a file in a post its post and name."""
    if str(rel).startswith("files/"): return ["file:" + str(rel)[6:]]
    c = canon(rel)
    return [f"path:projects/{n}/{p}" for p in dict.fromkeys((_beside_latest(*c), c[1])) for n in c[0]["trees"]] if c else []


HOUSE = {"thread-status", "keeper", "improve", "watchdog", "side", "tidy", "starter"}   # nobody answers a comment there
def chat_of(rel):
    """The chat of the agent who last changed a design's folder, in any of its copies, else the folder above it. "" when no edit says."""
    at = list(dict.fromkeys(x[5:].rsplit("/", 1)[0] for x in docs_of(rel) if x.startswith("path:projects/")))
    for fs in (at, [u for u in (a.rsplit("/", 1)[0] for a in at) if u.count("/") >= 2]):
        near = [x for a in fs for x in D._touched(a) if x[2] and x[2] not in HOUSE]
        if near: return max(near)[2]
    return ""


def newest(rel):
    """The design a path belongs to as read() has it, whichever copy or older version the path names, or None: {project, design}."""
    c = canon(rel)
    if not c: return None
    r = read(c[0]["name"]); d = next((d for d in r["designs"] if c[1] == d["main"] or c[1] in d["all"]), None)
    return {"project": r["project"], "title": r["title"], "design": d} if d else None


def projects():
    """The projects that hold a design, the one with the newest first: {projects: [{project, title, copies, n: {kind: how many}, t, newest: a design}], left}.
    left: folders not looked into yet. They are read one at a time in the background while someone keeps asking."""
    fams = families(); known = _summary(); out = []; stale = []
    for n, f in fams.items():
        t = max((max((D._touched("projects/" + c) or [(0,)])[-1][0], _STIR["at"].get(c, 0)) for c in f["trees"]), default=0); t = max(t, w if (w := _STIR["new"].get(n, 0)) <= time.time() else 0); k = known.get(n)
        if not k: stale.append((-t, n)); continue
        if (t > k["read"] or k["read"] > time.time() + 60) and abs(time.time() - k["read"]) > 120: stale.append((-t, n))   # edited since: read again, and shown as it was meanwhile
        if k["n"]: out.append({"project": n, "title": title(n), "copies": len(f["trees"]), **{x: k[x] for x in ("n", "t", "newest")}})
    _stir(); _WANT.update(t=time.monotonic(), names=[n for _, n in sorted(stale)])
    if stale and not _WANT["on"]:
        _WANT["on"] = True; threading.Thread(target=_reader, daemon=True).start()
    return {"projects": sorted(out, key=lambda p: -p["t"]), "left": sum(n not in known for _, n in stale)}


_WANT, _SUM = {"t": LONG, "saved": LONG, "names": [], "on": False}, {}
def _reader():
    """Reads the folders projects() asked for, one after another, and stops when nobody has asked for a minute."""
    done = set()
    try:
        while time.monotonic() - _WANT["t"] < 60:
            n = next((n for n in _WANT["names"] if n not in done), None)
            if n is None: break
            done.add(n); began = time.time()
            try: read(n)
            except chipfile.Busy: pass   # somebody's page is having it read
            except D.Gone: _sum_up(n, [], began)
            except Exception: _sum_up(n, None, began); _again(n)   # what is known of it stays in the list
    finally: _WANT["on"] = False


def _summary():
    with _L:
        if not _SUM:
            try: _SUM.update({k: v for k, v in json.loads((KEEP / "projects.json").read_text()).items() if {"n", "t", "newest", "read"} <= set(v)})
            except (OSError, ValueError, AttributeError, TypeError): pass
        return dict(_SUM)


def _sum_up(name, ds, began):
    """Keeps what the list of projects says about one, or with None for ds what it said before. began: when that read started, since what changed while it ran may not be in it."""
    was = _summary().get(name) or {}; n = {}
    for d in ds or (): n[d["kind"]] = n.get(d["kind"], 0) + 1
    v = {"n": n, "t": ds[0]["t"] if ds else 0, "newest": {k: ds[0][k] for k in ("kind", "name", "path", "ref", "merged", "t", "main") if k in ds[0]} if ds else None, "read": began}
    if ds is None and was: v = {**was, "read": began}
    with _L:
        same = {k: x for k, x in (_SUM.get(name) or {}).items() if k != "read"} == {k: x for k, x in v.items() if k != "read"}; _SUM[name] = v
        if same and time.monotonic() - _WANT["saved"] < 600: return
        _WANT["saved"] = time.monotonic()
        try: KEEP.mkdir(parents=True, exist_ok=True); f = KEEP / "projects.json"; tmp = f.with_suffix(f".{os.getpid()}.tmp"); tmp.write_text(json.dumps(_SUM)); tmp.replace(f)
        except OSError: pass


def of_chat(th, most=6):
    """The projects a conversation's agents have edited files in, newest edit first."""
    D._touched("projects/")   # reads what was added to the list of edits
    with D._L: hits = [(x[0], x[3]) for xs in D._WHO["by"].values() for x in xs if x[2] == th]
    seen = {}
    for t, p in sorted(hits, reverse=True):
        c = canon(p)
        if c: seen.setdefault(c[0]["name"], t)
        if len(seen) >= most: break
    return list(seen)


def _copies(repo):
    try: n = Path(repo).resolve().relative_to(PROJECTS.resolve()).as_posix()
    except (OSError, ValueError): return []
    f = next((f for f in families().values() if n in f["trees"]), None)
    return list(f["trees"]) if f else [n]


D.COPIES = _copies   # who made a merged version: whoever edited it in any of the copies


def _ref(common, name, deep=5):
    """The commit a ref stands at, from git's own small files: loose first, then packed. None when it isn't there."""
    try:
        v = D.small(common / name).strip()
        if v.startswith("ref: "): return _ref(common, v[5:], deep - 1) if deep else None   # as far as git follows one
        if re.fullmatch(r"[0-9a-f]{40,64}", v): return v
    except (OSError, ValueError): pass
    try: st = (common / "packed-refs").stat(); k = (st.st_mtime_ns, st.st_size)
    except OSError: return None
    with _L: c = _PACK.get(common)
    if not c or c[0] != k:
        try: c = (k, {l[41:]: l[:40] for l in D.small(common / "packed-refs", 64 << 20).splitlines() if len(l) > 41 and l[40] == " "})
        except (OSError, ValueError): return None
        with _L: _PACK[common] = c
    return c[1].get(name)


def _head(tree, common):
    """The commit a working copy is on, or None when it has none yet."""
    try: v = D.small(D.own_dir(tree) / "HEAD").strip()
    except (OSError, IndexError, ValueError): return None
    return _ref(common, v[5:]) if v.startswith("ref: ") else v if re.fullmatch(r"[0-9a-f]{40,64}", v) else None


def _sources(fam):
    """[(copy, commit)], and the merged branch as last fetched: (its name, commit, a copy that has it) or None. A clone's may be older, so the newest is taken."""
    out, tips = [], {}
    for c, names in fam["repos"].items():
        out += [(n, h) for n in names if (h := _head(fam["trees"][n], c))]
        r = next((r for r in ("origin/main", "origin/master") if _ref(c, "refs/remotes/" + r)), None)
        for r in (r, D.follows(c)):   # a repo whose main follows another remote gets its merges there
            if r and (h := _ref(c, "refs/remotes/" + r)): tips.setdefault(h, (r, fam["name"] if fam["name"] in names else names[0]))
    def when(h):
        with _L: t = _WHEN.get(h)
        if t is None:
            try: t = int(D._git(fam["trees"][tips[h][1]], "log", "-1", "--no-show-signature", "--format=%ct", h).split()[0])
            except (*TROUBLE, IndexError): return 0
            with _L: _WHEN[h] = t
        return t
    top = next(iter(tips), None) if len(tips) < 2 else max(tips, key=lambda h: (tips[h][0].endswith("/main"), when(h)))
    return (out or [(n, None) for n in fam["trees"]])[:MAX_TREES], (tips[top][0], top, tips[top][1]) if top else None


def _ours(p, k=FILES): return p.lower().endswith(k.exts) or k is FILES and SPAR.search(p) is not None


def _index(tree, kind=FILES):
    """{path: (blob, size, mtime ns)} of a copy's design files as git last saw them. git is asked again only when its index changed."""
    try: st = (D.own_dir(tree) / "index").stat(); k = (st.st_mtime_ns, st.st_size)
    except (OSError, IndexError, ValueError): return {}
    with _L:
        c = kind.idx.get(tree)
        if c and c[0] == k: return c[1]
    out, last = {}, None
    raw = D._git(tree, "ls-files", "-s", "--debug", "-z", "--", *kind.spec, walk=True).decode("utf-8", "surrogateescape")
    for part in raw.split("\0"):   # "MODE BLOB STAGE\tPATH" NUL "  ctime: s:ns\n  mtime: s:ns\n ... size: N\tflags: F\n" then the next one's head
        m = re.search(r"\n?  mtime: (\d+):(\d+)\n.*?  size: (\d+)\t[^\n]*\n", part, re.S)
        if m and last: out[last[0]] = (last[1], int(m[3]), int(m[1]) * 10**9 + int(m[2]))
        head = part[m.end():] if m else part; h = re.fullmatch(r"(\d+) ([0-9a-f]{40,64}) \d\t(.+)", head, re.S)
        last = (h[3], h[2]) if h and h[1] in ("100644", "100755") else None
        if last: out.setdefault(last[0], (last[1], -1, -1))   # a git that prints no times: every file is then read and compared
    with _L: kind.idx[tree] = (k, out)
    return out


COMMITS = 600   # more than all projects have copies: one with 138 of them asked git for each one's commit again at every read when this was 100
def _commit(tree, sha, kind=FILES):
    """{path: blob} of the design files in one commit."""
    with _L:
        if sha in kind.tree: return kind.tree[sha]
    out = {}
    for e in D._git(tree, "ls-tree", "-r", "-z", "--full-tree", sha, walk=True).split(b"\0"):
        meta, _, name = e.partition(b"\t"); a = meta.split()
        if len(a) == 3 and a[1] == b"blob" and a[0] != b"120000" and _ours(p := name.decode("utf-8", "surrogateescape"), kind): out[p] = a[2].decode()
    with _L:
        while len(kind.tree) >= COMMITS: del kind.tree[next(iter(kind.tree))]   # the oldest
        kind.tree[sha] = out
    return out


# What git said of each copy's files and commits, and the ids worked out for files saved since, are on disk too: without them the first read after a restart asked
# git 270 times in a project with 138 copies (18 s on a busy machine). An index and a file count only with the size and times they had, and a commit never changes.
SEEN, _SEEN = KEEP / "seen", {}
MAKES = (Path(__file__), ("SPAR", "_ours", "_index", "_commit", "_seen_of", "_recall")), (Path(D.__file__), ("_blob_id",))   # what decides what is in them. Name here what you add
# Not counted: git's flags (D._git), where a copy's index is (D.own_dir) and D.MAX_ALL. After a change there that makes these files wrong, delete the folder.


def _text(f, names):
    """What these functions and constants of a Python file say; the whole file when one isn't found."""
    s = f.read_text(encoding="utf-8"); at, ls = {}, s.split("\n")   # as Python counts lines
    for x in ast.parse(s).body:
        for n in [x.name] if isinstance(x, ast.FunctionDef) else [t.id for t in x.targets if isinstance(t, ast.Name)] if isinstance(x, ast.Assign) else (): at[n] = "\n".join(ls[min([x.lineno, *(d.lineno for d in getattr(x, "decorator_list", ()))]) - 1:x.end_lineno]) + "\n"
    return "".join(at[n] for n in names) if at.keys() >= set(names) else s


# Not the hash of the whole file, as the lists once had: any update of it then made the first read of each project start from nothing, and the biggest page failed after 20 s.
_FACTS = hashlib.sha256("".join(_text(*m) for m in MAKES).encode()).hexdigest()[:16]


def _seen_of(fam, kind, heads):
    """(What there is to keep of a project now, a mark that differs once that does)."""
    roots = tuple(f"{t}/" for t in fam["trees"].values())
    with _L: idx = {str(t): kind.idx[t] for t in fam["trees"].values() if t in kind.idx}; heads = {h: kind.tree[h] for h in heads if h in kind.tree}
    with D._L: ids = [[*k, b] for k, b in D._BLOB.items() if k[0].startswith(roots) and _ours(k[0], kind)]
    return {"code": _FACTS, "kinds": [*kind.exts, *kind.spec], "idx": idx, "commits": heads, "ids": ids}, (sorted((t, v[0]) for t, v in idx.items()), sorted(heads), sorted(map(tuple, ids)))


def _recall(fam, kind):
    """Takes what was kept of a project into memory, once after a start. What is damaged, or was written before the code that reads these from git changed (_FACTS), isn't used."""
    k = fam["name"], kind.tag
    if k in _SEEN: return
    _SEEN[k] = None, LONG
    try:
        d = json.loads(_list(fam["name"] + kind.tag, SEEN).read_text())
        if d["code"] != _FACTS or d["kinds"] != [*kind.exts, *kind.spec]: return   # the kinds of files come from other files too
        idx = {t: ((int(v[0][0]), int(v[0][1])), {p: (str(b), int(n), int(m)) for p, (b, n, m) in v[1].items()}) for t, v in d["idx"].items()}
        commits = {h: dict(v) for h, v in d["commits"].items()}; ids = {(str(p), int(n), int(m), int(c)): str(b) for p, n, m, c, b in d["ids"]}
    except (OSError, ValueError, KeyError, TypeError, AttributeError, IndexError): return
    with _L:
        for t in fam["trees"].values():
            if str(t) in idx: kind.idx.setdefault(t, idx[str(t)])
        for h, v in commits.items(): kind.tree.setdefault(h, v)
    with D._L:
        for i, b in ids.items(): D._BLOB.setdefault(i, b)
    _SEEN[k] = _seen_of(fam, kind, commits)[1], LONG


def _remember(fam, kind, src, mg):
    """Writes it down when it changed, at most every ten minutes: what is missing is asked for again, no more."""
    k = fam["name"], kind.tag; was, t = _SEEN.get(k, (None, LONG))
    if time.monotonic() - t < 600: return
    d, mark = _seen_of(fam, kind, {h for _, h in src if h} | ({mg[1]} if mg else set()))
    if mark == was: return
    _SEEN[k] = mark, time.monotonic()
    try: SEEN.mkdir(parents=True, exist_ok=True); f = _list(fam["name"] + kind.tag, SEEN); tmp = f.with_suffix(f".{os.getpid()}.{threading.get_ident()}.tmp"); tmp.write_text(json.dumps(d, separators=(",", ":"))); tmp.replace(f)
    except (OSError, ValueError): pass


def _untracked(name, tree, repo=True, kind=FILES):
    """New files in a copy someone works in, which git doesn't know yet: {path: None}. In a folder with no repo, all its design files."""
    with _L: c = kind.new.get(tree)
    if c and time.monotonic() - c[0] < 60: return c[1]
    if not repo:
        out, whole = _walk(tree, kind=kind)
        if not whole: out.update((p, None) for p in _had_files(name) if p not in out and _ours(p.rsplit("/", 1)[-1], kind) and _reached(tree, p)); _again(name)   # a busy machine: what it didn't get to is as it was
        with _L: kind.new[tree] = (time.monotonic(), out)
        return out
    out = {}
    if _worked(name, tree) > time.time() - RECENT:
        try: out = dict.fromkeys(_unknown(tree, kind))
        except TROUBLE: pass
    if kind is PAPERS: out.update(_sheets(tree))
    else: near = _near(tree); out = {**out, **_runs(tree, near), **_built(tree, near, {**_index(tree), **out})}
    with _L: kind.new[tree] = (time.monotonic(), out)
    return out


def _all_of(r):
    """Every file a kept list names: each design's own, the other of a pair, its pictures, drawings and results, and the trials folded away."""
    return {*r["folds"], *r["folds"].values(), *(p for d in r["designs"] for p in (d["main"], *d["files"], *d.get("beside", ()), *(p for v in d["more"].values() for p in v)))}


def _had_files(name):
    """The files the last list of a project was made of."""
    try: c = _OUT.get(name); r = c[1] if c else json.loads(_list(name).read_text())["list"]; return _all_of(r)
    except (OSError, ValueError, KeyError, TypeError, AttributeError): return set()


def _reached(tree, p):
    """Whether _walk would come to a file if it had the time: still there, through no link, and in no folder it leaves out."""
    f = tree / p; ds = [d for d in f.parents if d == tree or d.is_relative_to(tree)]
    try: return f.is_file() and not f.is_symlink() and not any((d / ".no-designs").exists() or d != tree and (d.is_symlink() or (d / ".git").exists()) for d in ds)
    except OSError: return False


def _again(name):
    """Has a project read again in a few minutes, at most once an hour: its last read failed or was cut short."""
    now = time.time()
    with _L:
        if _STIR["new"].get(name, 0) <= now: _STIR["new"][name] = _STIR["tried"][name] = min(max(now, _STIR["tried"].get(name, 0) + 3600), now + 3600)   # within the hour of the last reason: when that hour is over


def _worked(name, tree):
    """When somebody last worked in a copy: its last touch, or when its folder last changed."""
    rec = D._touched("projects/" + name)
    try: return max(rec[-1][0] if rec else 0, tree.stat().st_mtime)
    except OSError: return 0


def _unknown(tree, kind=FILES):
    """The files in a copy that git doesn't know and wasn't told to ignore; none of them when there are over 4000: nobody made those by hand."""
    out = [p for p in D._git(tree, "ls-files", "-o", "--exclude-standard", "-z", "--", *kind.spec, timeout=20, walk=True).decode("utf-8", "surrogateescape").split("\0") if p and not OBJECT.search(p)]
    return out if len(out) <= 4000 else []


# A board can be drawn, left and never committed. Git is asked for such files in every copy, but in one nobody has worked in for RECENT only once a day and
# behind the page: over the 60 copies of a big project it takes half a minute. What it said is on disk, so a restart asks nothing again.
LEFT, _LEFT, _ASKING, _ASK = KEEP / "left", {}, set(), threading.Lock()


def _part_of(p):
    """(The folder of the design a file is part of, its kind), near enough, from its path alone."""
    *ps, n = p.lower().split("/")
    while len(ps) > 1 and ps[-1] in PLAIN: ps.pop()
    return "/".join(ps), next((i for i, e in enumerate((D.KICAD, MODEL, CHIP)) if n.endswith(e)), 3)


def _kept(name):
    """What git said last about each copy nobody works in, from memory or else from disk."""
    with _L: kept = _LEFT.get(name)
    if kept is None:
        try: kept = {n: v for n, v in json.loads(_list(name, LEFT).read_text()).items() if isinstance(v["t"], (int, float)) and isinstance(v["at"], str) and isinstance(v["files"], list) and all(isinstance(p, str) for p in v["files"])}
        except (OSError, ValueError, KeyError, TypeError, AttributeError): kept = {}
        with _L: _LEFT[name] = kept
    return kept


def _left(name, fam, copies):
    """{copy: [files git doesn't know]} of the copies nobody has worked in lately, as last asked. What is due is asked again behind the page (_ask_left)."""
    kept = _kept(name)
    now = time.time(); at = {n: w for n in copies if (w := _worked(n, fam["trees"][n])) <= now - RECENT}
    due = [n for n, w in at.items() if n not in kept or kept[n]["at"] != str(fam["trees"][n]) or not max(w, now - DAY, 0 if kept[n].get("no") else _STIR["at"].get(n, 0)) < kept[n]["t"] <= now]
    due.sort(key=lambda n: kept[n].get("no", 0) if n in kept else 0)   # those that failed come last: _ask_left stops after three, and the others would never get their turn
    with _L: go = bool(due) and name not in _ASKING; go and _ASKING.add(name)
    if go:
        try: threading.Thread(target=_ask_left, args=(name, fam, due), daemon=True).start()
        except RuntimeError:   # the machine has no thread to give: the next read asks
            with _L: _ASKING.discard(name)
    return {n: kept[n]["files"] for n in at if n in kept and kept[n]["at"] == str(fam["trees"][n])}


def _ask_left(name, fam, due):
    """Asks git in these copies, one at a time for the whole app, and writes down what it said."""
    try:
        with _ASK:
            got, bad = {}, 0
            for n in due:
                t, at = time.time(), str(fam["trees"][n])
                try: got[n] = {"t": t, "at": at, "files": _unknown(fam["trees"][n])}
                except TROUBLE:   # what it said before stands, and it is asked again in an hour. After three the other projects get their turn: the next read asks the rest.
                    was = _LEFT.get(name, {}).get(n, {}); got[n] = {"t": t - DAY + 3600, "at": at, "files": was["files"] if was.get("at") == at else [], "no": 1}; bad += 1
                    if bad == 3: break
            with _L:
                if any(v["files"] != _LEFT.get(name, {}).get(n, {}).get("files", []) for n, v in got.items()): _STIR["new"][name] = time.time()   # the list of projects has it read again
                kept = _LEFT[name] = {n: v for n, v in {**_LEFT.get(name, {}), **got}.items() if n in fam["trees"]}
            try: LEFT.mkdir(parents=True, exist_ok=True); f = _list(name, LEFT); tmp = f.with_suffix(f".{os.getpid()}.{threading.get_ident()}.tmp"); tmp.write_text(json.dumps(kept)); tmp.replace(f)
            except OSError: pass
    finally:
        with _L: _ASKING.discard(name)


# A board drawn by a script is in no log of edits, so its copy still counts as one nobody works in, and the board would show a day later. The folders say it sooner:
# one changes when a file is put in it. Git is asked again after such a change. The folders are looked at every five minutes, so one that keeps changing has git asked no more often than that.
# A board put in an old folder that never held a design isn't found this way. For those each project is read again once a day, whether or not somebody opens it, and that read asks git.
_STIR = {"t": LONG, "on": False, "at": {}, "new": {}, "tried": {}}   # at: {copy: when a folder that holds one of its designs, or one above it, or a new one in those, last changed}; new: {project: when it has to be read again: _ask_left found other files, git's last answer there is a day old, or its last read failed or was cut short}; tried: {project: when one of the last three reasons was given}
def _stir():
    """Has those folders looked at behind the page, at most every five minutes."""
    with _L:
        if _STIR["on"] or time.monotonic() - _STIR["t"] < 300: return
        _STIR["on"] = True
    try: threading.Thread(target=_stirred, daemon=True).start()
    except RuntimeError: _STIR["on"] = False


def _stirred():
    try:
        at = {}
        for name, fam in families().items():
            try: _stirred_in(name, fam, at)
            except Exception: pass   # never read (its first read asks), or its list can't be used: the others still get their turn
        _STIR["at"] = at
    finally: _STIR.update(on=False, t=time.monotonic())


def _stirred_in(name, fam, at):
    c = _OUT.get(name); r = c[1] if c else json.loads(_list(name).read_text())["list"]; ds = set(); kept = None
    for p in {*r["folds"], *(p for d in r["designs"] for p in (d["main"], *d["files"]))}:
        while (p := p.rpartition("/")[0]) and p not in ds: ds.add(p)
    for n, tree in fam["trees"].items():
        if _worked(n, tree) > time.time() - RECENT: continue
        todo = [(tree / d, 0) for d in ds]; more = 300; day = time.time() - DAY
        while todo:
            d, deep = todo.pop()
            try:
                t = os.stat(d).st_mtime; at[n] = max(at.get(n, 0), min(t, time.time()))
                if t < day or deep == 3 or more <= 0: continue   # git has been asked since
                new = [Path(e.path) for e in os.scandir(d) if e.is_dir(follow_symlinks=False) and not e.name.startswith(".") and e.name != "node_modules" and str(Path(e.path).relative_to(tree)) not in ds]   # a design may be on its way in one of these
                todo += [(e, deep + 1) for e in new[:more]]; more -= len(new)
            except OSError: pass   # this copy hasn't got that folder
        if kept is None: kept = _kept(name)
        k, now = kept.get(n) if fam["repos"] else {"t": _summary().get(name, {}).get("read", 0)}, time.time()   # none: it was worked in until now, and git was never asked this way. A folder with no repo is looked through at each read
        if (not k or k["t"] + DAY + (DAY - 3600 if k.get("no") and at.get(n, 0) <= day else 0) <= now) and now - _STIR["tried"].get(name, 0) > 3600:   # after a failure: in an hour when a folder has just changed, else the next day
            _STIR["new"][name] = _STIR["tried"][name] = now   # it stays due until git was asked, for whatever reason a read didn't get to it, and is tried once an hour


def _dirs(d):
    """The folders in one, without git's own and without links to folders."""
    try:
        with os.scandir(d) as es: return [e.name for e in es if e.name != ".git" and e.is_dir(follow_symlinks=False)]
    except OSError: return []


def _near(tree):
    """(The runs/ folders near the top of a copy, its out/ folders and what is in those, whether it has blocks/), each as its parts. One pass, for each folder is a wait on
    a busy disk and a project can have 138 copies: a pattern for each place looked in the same ones up to nine times."""
    one = _dirs(tree); runs = [("runs",)] if "runs" in one else []; outs = [("out",)] if "out" in one else []
    for a in one:
        for b in _dirs(tree / a):
            if b == "runs": runs.append((a, b))
            if b == "out": outs += [(a, b), *((a, b, c) for c in _dirs(tree / a / b) if c != "out")]
            if os.path.isdir(tree / a / b / "out"): outs += [(a, b, "out"), *((a, b, "out", c) for c in _dirs(tree / a / b / "out"))]
    return runs, outs, "blocks" in one


def _runs(tree, near):
    """The layout from each chip block's newest hardening run. The flow (LibreLane, as chip-flow runs it) keeps its runs out of git, so nothing else finds a chip before its release."""
    out, top = {}, tree.resolve(); gds = "*/final/gds/*.gds"
    for fs in (*(tree.joinpath(*ps).glob(gds) for ps in near[0]), *(tree.glob(f"blocks/{at}/harden/runs/{gds}") for at in ("*", "*/*") if near[2])):
        new = {}
        for f in itertools.islice(fs, 200):
            try: rel = str(f.relative_to(tree)); s = f.lstat(); own = f.resolve() == top / rel and (s.st_mode & 0o170000) == 0o100000   # nothing through a link
            except (OSError, ValueError, RuntimeError): continue
            k = rel.rsplit("/", 4)[0], f.name
            if own and (k not in new or new[k][0] < s.st_mtime): new[k] = s.st_mtime, rel
        out.update({rel: None for _, rel in new.values()})
    return out


def _built(tree, near, known):
    """The models a script wrote to an out/ folder that git is told to ignore, as mech's own .gitignore does. Where git knows one of a folder's models, the others were left out on purpose."""
    out, top = {}, tree.resolve()
    for ps in near[1][:400]:
        try:
            d = tree.joinpath(*ps)
            if _skip(ps) or _fold(ps) or not d.is_dir() or d.resolve() != top.joinpath(*ps): continue   # nothing through a link
            with os.scandir(d) as es: fs = ["/".join((*ps, e.name)) for e in itertools.islice(es, 1000) if e.name.lower().endswith(MODEL) and e.is_file(follow_symlinks=False)]
        except (OSError, ValueError, RuntimeError): continue
        if not any(f in known for f in fs): out.update(dict.fromkeys(fs))
    return out


def _walk(tree, most=30000, deep=7, secs=4, kind=FILES):
    """({design file: None} of a folder with no repo, whether the time was enough), looked for within bounds; a repo inside it is a project of its own.
    A folder with a .no-designs file in it is left out with all it holds: copies kept for something else, as a demo's are."""
    out, todo, end = {}, [(str(tree), "", 0)], time.monotonic() + secs
    while todo and most > 0 and time.monotonic() < end:
        d, rel, k = todo.pop()
        try: es = list(os.scandir(d))
        except OSError: continue
        if any(e.name == ".no-designs" or k and e.name == ".git" for e in es): continue
        for e in es:
            most -= 1
            if e.name.startswith(".") or e.is_symlink(): continue
            if e.is_dir(follow_symlinks=False):
                if k < deep and e.name not in ("node_modules", "venv", "__pycache__", "site-packages"): todo.append((e.path, rel + e.name + "/", k + 1))
            elif _ours(e.name, kind): out[rel + e.name] = None
    return out, not (todo and most > 0)


def _put_in(tree, late):
    """When each content of late [(author's time, blob, path, ...)] was first in its commit, or None. An amend and a rebase both keep the author's time and
    make a new commit; the earlier ones are in git's log of where its branches were. Content that none of those has came with an amend."""
    if not late: return []
    was, asks = {}, []
    try:
        for l in D._git(tree, "log", "-g", "--all", "--no-show-signature", "--format=%at %ct %H", timeout=60, walk=True).decode().splitlines():
            at, ct, sha = l.split(); was.setdefault(at, set()).add((int(ct), sha))
        for i, (at, b, p, *_) in enumerate(late):
            if len(was.get(at, ())) > 1 and "\n" not in p: asks += [(i, b, ct, f"{sha}:{p}") for ct, sha in was[at]]
        if not asks: return [None] * len(late)
        has = D._git(tree, "cat-file", "--batch-check=%(objectname)", data="".join(q + "\n" for *_, q in asks).encode("utf-8", "surrogateescape"), timeout=60, walk=True).decode("utf-8", "replace").splitlines()
    except (*TROUBLE, ValueError): return [None] * len(late)
    out = [None] * len(late)
    for (i, b, ct, _), h in zip(asks, has):
        if h == b and (out[i] is None or ct < out[i]): out[i] = ct
    return out


def _history(common, tree, tips, kind=FILES):
    """{path: {blob: [when that content was last put there in a commit, commit, title]}}, kept on disk. Only commits not seen before are read.
    By path, so that committing a copy of a board (latest/) doesn't make the board itself look new.
    The author's time, so that a rebase doesn't make old work look new, unless it is after the commit's own or git's own log says that an
    amend put the content in later (_put_in); a revert puts old content back at a new time. A merge counts for the files it joined itself (-c): they are in neither side."""
    f = KEEP / (hashlib.sha256((str(common) + kind.tag).encode()).hexdigest()[:24] + ".json")
    with _L: h = kind.hist.get(common)
    if h is None:
        try: h = json.loads(f.read_text()); assert h["v"] == 3
        except (OSError, ValueError, KeyError, AssertionError, TypeError): h = {"v": 3, "tips": [], "blobs": {}}
    tips = {t for t in tips if t}; new = sorted(tips - set(h["tips"]))
    if not new:
        with _L: kind.hist[common] = h
        return h["blobs"]
    revs = "".join(t + "\n" for t in new) + "".join("^" + t + "\n" for t in h["tips"])
    cut = os.urandom(8).hex()   # no commit's title can hold it
    ask = lambda revs: D._git(tree, "log", "--stdin", "--ignore-missing", "-c", "--no-show-signature", "--no-ext-diff", "--no-textconv", "--no-renames", "--raw", "--no-abbrev", "-z",
                 f"--format=%x01{cut}%h%x02%at%x02%ct%x02%s%x03{cut}", data=(revs + "--\n" + "".join(s + "\n" for s in kind.spec)).encode(), timeout=180, walk=True).decode("utf-8", "surrogateescape")
    try: raw = ask(revs)
    except RuntimeError:   # a commit read before may be gone: git cleared it away, or, when all of them are, another repo is at this path now and what was kept isn't its
        got = D._git(tree, "cat-file", "--batch-check", data="".join(t + "\n" for t in h["tips"]).encode(), walk=True).decode().splitlines(); left = [t for t, l in zip(h["tips"], got) if not l.endswith(" missing")]
        if len(left) == len(h["tips"]): raise
        if not left: h = {"v": 3, "tips": [], "blobs": {}}
        raw = ask("".join(t + "\n" for t in tips) + "".join("^" + t + "\n" for t in left))
    blobs = {p: dict(bs) for p, bs in h["blobs"].items()}; now = int(time.time()); late = []   # late: what is in a commit made well after its author's time
    def put(b, p, t, c, title):
        bs = blobs.setdefault(p, {})
        if b not in bs or bs[b][0] < t: bs[b] = [t, c, title]
    for part in raw.split("\x01" + cut)[1:]:
        info, _, rows = part.partition("\x03" + cut); a = info.split("\x02", 3)
        if len(a) < 4 or not (a[1].isdigit() and a[2].isdigit()): continue
        t = min(int(a[1]), int(a[2]), now); title = a[3].encode("utf-8", "surrogateescape").decode("utf-8", "replace").strip()[:200]; title = "" if title in D.AUTO else title; there = re.findall(r":+(?:\d+ )+(?:[0-9a-f]{40,64} )+?([0-9a-f]{40,64}) [AMT]+\0([^\0]+)", rows)   # a merge has an id for each side before the one it made
        if int(a[2]) - int(a[1]) > 600: late += [(a[1], b, p, a[0][:12], title) for b, p in there]
        for b, p in there: put(b, p, t, a[0][:12], title)
    for (_, b, p, c, title), t in zip(late, _put_in(tree, late)):
        if t: put(b, p, min(t, now), c, title)
    h = {"v": 3, "tips": sorted(tips), "blobs": blobs}
    try:
        KEEP.mkdir(parents=True, exist_ok=True); tmp = f.with_suffix(f".{os.getpid()}.{threading.get_ident()}.tmp"); tmp.write_text(json.dumps(h, separators=(",", ":"))); tmp.replace(f)
    except OSError: pass
    with _L: kind.hist[common] = h
    return blobs


def _names(fam, src, merged, idx):
    """What group() asks for: names(paths) gives {path: the sheet files that schematic names in any of the copies}."""
    kept = {}; clone = {n: c for c, ns in fam["repos"].items() for n in ns}
    def names(ps):
        ask = {}
        for p in [p for p in ps if p not in kept]:
            kept[p] = set()
            if merged and p in merged[3]: ask.setdefault(clone[merged[2]], []).append((p, merged[3][p]))
            for n, _ in src:
                e = idx[n][0].get(p)
                if e is None and p not in idx[n][1]: continue
                f = fam["trees"][n] / p
                try:
                    s = f.lstat()
                    if (s.st_mode & 0o170000) != 0o100000: continue
                    if e and (e[1], e[2]) == (s.st_size, s.st_mtime_ns): ask.setdefault(clone[n], []).append((p, e[0]))
                    else: kept[p] |= D.S.names_of(f)
                except (OSError, ValueError): continue
        for c, pbs in ask.items():
            try: got = _any(fam["repos"][c], lambda n: D.sheets_in(fam["trees"][n], {b for _, b in pbs}))
            except TROUBLE: continue
            for p, b in pbs: kept[p] |= got.get(b, set())
        return {p: kept[p] for p in ps}
    return names


def _versions(x, fam, src, merged, idx, blobs):
    """Every different version of design x among the copies, newest first: {t, where: [folder names], merged, draft, title, rev, files: {path: content}, saved: when its main file was}."""
    vs = {}; now = time.time()
    def committed(name, head):
        try: return _commit(fam["trees"][name], head, x.get("read", FILES)) if head else {}
        except TROUBLE: return {}
    def put(files, t, where, draft, last, saved, when, back=False):   # back: a version put back by hand is not the commit it once was
        k = (back, *sorted(files.items())); v = vs.setdefault(k, {"t": t, "where": [], "merged": False, "draft": draft, "rev": last and last[1][:9], "title": last[2] if last else "", "main": x["main"] in files, "files": files, "saved": saved, "when": when})
        if where is None: v["merged"] = True
        else: v["where"].append(where)
    fs = x["files"]
    if merged:
        tree = merged[3]; have = {p: tree[p] for p in fs if p in tree}
        if have:
            last = max((blobs[p][b] for p, b in have.items() if b in blobs.get(p, ())), default=None, key=lambda b: b[0])
            put(have, last[0] if last else 0, None, False, last, blobs.get(x["main"], {}).get(have.get(x["main"]), (0,))[0], {p: blobs.get(p, {}).get(b, (0,))[0] for p, b in have.items()})
    for name, head in src:
        ix, new = idx[name]; have, t, draft, last, saved, back, when = {}, 0, False, None, 0, False, {}
        for p in fs:
            e = ix.get(p)
            if e is None and p not in new: continue
            f = fam["trees"][name] / p
            try: s = f.lstat()
            except OSError: draft = draft or e is not None; continue   # deleted in this copy, not committed
            if (s.st_mode & 0o170000) != 0o100000: continue
            b = e[0] if e and (e[1], e[2]) == (s.st_size, s.st_mtime_ns) else None
            if b is None:
                try: b = D._blob_id(f)
                except OSError: continue
            have[p] = b
            c = blobs.get(p, {}).get(b)
            if c and any(o[0] > c[0] for o in blobs[p].values()) and (was := blobs[p].get(committed(name, head).get(p))) and was[0] > c[0]: c = None; back = True   # older than what this copy has committed: old content put back over it by hand
            if c:
                if last is None or c[0] > last[0]: last = c
                at = c[0]
            else: draft = True; at = min(s.st_mtime, s.st_ctime, now)   # a file can carry any time it was given, and a later one than now would stay the newest
            t = max(t, at); when[p] = at
            if p == x["main"]: saved = at
        if have: put(have, t, name, draft, last, saved, when, back)
    for v in vs.values():   # every file of that version, to say which drawings and results it has
        w = v["where"][0] if v["where"] else None; v["has"] = merged[3] if w is None else {**idx[w][0], **idx[w][1]}; v["every"] = list(vs.values())
    out = sorted((v for v in vs.values() if v["main"]), key=lambda v: (v["t"], v["saved"], v["merged"], not v["draft"]), reverse=True)   # saved: a sheet that both have can be the newest file of each, and the board under it later in one
    m = next((v for v in out if v["merged"]), None)
    if m and out[0] is not m and out[0]["t"] < time.time() - STALE: out.remove(m); out.insert(0, m)
    return out


def _sheet(x, v):
    """(the version whose schematic was saved later than the one of v, the version of board x that opens; when; when v's own was), or None. A schematic often goes on
    without its board, on a branch that has no board at all. Only the sheets the two don't share count, and a copy that was left doesn't (STALE)."""
    root = x["main"][:-10] + ".kicad_sch"; mine = v["files"]; out = []
    if not x["main"].endswith(".kicad_pcb") or root not in mine: return None
    left = time.time() - STALE if any(o["merged"] for o in v["every"]) else 0
    for o in v["every"]:
        other = [p for p in {**mine, **o["files"]} if p.endswith(".kicad_sch") and mine.get(p) != o["files"].get(p)]
        t, was = (max((w["when"][p] for p in other if p in w["files"]), default=0) for w in (o, v))
        if root in o["files"] and t > was and (o["merged"] or t >= left): out.append((t, o["merged"], was, o))
    if not out: return None
    t, _, was, o = max(out, key=lambda r: r[:2]); return o, t, was


def _ahead(x, vs, y, ys, blobs):
    """The version in y (the board of the same name in latest/) that is newer than design x, or None: a board x's own file never held, saved later than
    the one x has. Some work puts each new layout there first. Its versions are ys, x's are vs."""
    held = {*blobs.get(x["main"], ()), *(v["files"].get(x["main"]) for v in vs)}; last = max((v["saved"] for v in vs if v["t"] <= vs[0]["t"]), default=0)
    left = time.time() - STALE if any(v["merged"] for v in vs + ys) else 0   # as _versions has it for a copy that was left
    new = [v for v in ys if v["files"][y["main"]] not in held and v["saved"] > last and (v["merged"] or v["saved"] >= left)]
    return max(new, key=lambda v: (v["saved"], v["merged"], v["t"]), default=None)


def _pair(name, x, vs, y, ys, mg, fam, blobs):
    """_design() of a board that has another of its name in latest/ (y): whichever of the two is newer. beside: {file of the other one: which copies have
    the same there as the one that opens, as `at` and `merged`}."""
    v = _ahead(x, vs, y, ys, blobs); base = lambda p: p.rsplit("/", 1)[-1]; names = lambda ps: {base(p): p for p in ps}
    if v:
        more = {k: [*y["more"].get(k, ()), *x["more"].get(k, ())] for k in {**y["more"], **x["more"]}}; own = x["main"].rpartition("/")[0]
        d = _design(name, {**x, "main": y["main"], "files": y["files"], "more": more}, [v, *({**o, "x": x, "dir": base(own)} for o in vs)], mg, fam)
        d["past"] = []; d["beside"] = {p: {"at": [], "merged": False} if p == x["main"] else {"at": list(fam["trees"]), "merged": True} for p in x["files"]}   # a sheet that is open there stays: it may be the later one
        d["all"] = [*d["all"], *x["files"]]; return d
    d = _design(name, x, vs, mg, fam); now = names(p for p in vs[0]["files"] if not p.endswith((".kicad_pro", ".kicad_dru")))
    like = [o for o in ys if all(vs[0]["files"].get(now.get(base(p))) == b for p, b in o["files"].items() if base(p) in now)]
    d["beside"] = dict.fromkeys(y["files"], {"at": [n for o in like for n in o["where"]], "merged": any(o["merged"] for o in like)}); return d


def _whole_board(rel, ref=""):
    """(the names of a board's parts, how many pieces of wire it has) at a path from home, or as merged at ref. Kept while the file stays as it is."""
    f = D.at(D.HOME / rel, None, ref) if ref else D.HOME / rel; s = f.stat(); k = str(f), s.st_mtime_ns, s.st_size
    with _L: got = _WHOLE.get(k)
    if got is None:
        if s.st_size > BIG: return frozenset(), 0
        b = f.read_bytes(); got = frozenset(re.findall(rb'\((?:property "Reference"|fp_text reference) "?([^"\s)]+)', b)), len(re.findall(rb"\n(?:\t|  )\((?:segment|arc)\b", b))
        with _L:
            if len(_WHOLE) > 500: _WHOLE.clear()
            _WHOLE[k] = got
    return got
_WHOLE = {}


def _next(name, d, xs, src, merged, idx, blobs, mg, fam):
    """The board among a design's trials (xs) that the work has gone on in, as _open() names it with t, draft, title and main, or None: saved after the design,
    never the design's own content, with nearly all its parts and as much wire. A trial of one corner, or one that starts over, is not it,
    nor is a file that was never committed: a simulation makes itself such boards by the dozen."""
    held = {b for p in (d["main"], *d.get("beside", ())) for b in blobs.get(p, ())}; left = time.time() - STALE if merged else 0; late = []
    for x in xs:   # a first look at the times alone: there can be hundreds
        p = x["main"]; bs = blobs.get(p)
        if not bs: continue
        t = bs[merged[3][p]][0] if merged and merged[3].get(p) in bs else 0
        for n, _ in src:
            e = idx[n][0].get(p)
            if e is None and p not in idx[n][1]: continue
            try: s = (fam["trees"][n] / p).lstat()
            except OSError: continue
            t = max(t, bs[e[0]][0] if e and (e[1], e[2]) == (s.st_size, s.st_mtime_ns) and e[0] in bs else s.st_mtime)
        if t > d["t"]: late.append((t, p, x))
    found = [(v["saved"], x, v) for _, _, x in sorted(late, key=lambda r: r[:2], reverse=True)[:12] for v in _versions(x, fam, src, merged, idx, blobs)[:1]
             if v["saved"] > d["t"] and (v["merged"] or v["saved"] >= left) and v["files"][x["main"]] not in held]
    for t, x, v in sorted(found, key=lambda r: r[0], reverse=True):
        try:
            o = _open(name, x, v, mg, fam); mine, wire = _whole_board(d["path"], d.get("ref", "")); its, w = _whole_board(o["path"], o.get("ref", ""))
            if mine and len(mine & its) >= .95 * len(mine | its) and w >= .9 * wire: return {**o, "t": t, "draft": v["draft"], "title": v["title"], "main": x["main"]}
        except (*TROUBLE, KeyError): continue   # one that can't be read is no draft to offer
    return None


def _pairs(p, had):
    """Whether a file is a board in latest/, or its sheet or project there, beside a board of its name that git has: in the folder around it or in the design's own one there (kicad/)."""
    d, _, n = p.rpartition("/"); up, _, last = d.rpartition("/"); b = n.rpartition(".")[0] + ".kicad_pcb"
    return last.lower() == "latest" and bool(up) and n.endswith(D.KICAD) and any(f"{up}/{k}{b}" in had for k in ("", *(x + "/" for x in PLAIN)))


def _gather(fam, kind=FILES):
    """What is read of all of a project's copies: (copies with their commits, the merged branch, {copy: (files git knows, new files)}, _history(), the merged
    branch with its files, the names of what couldn't be read, every path, the layouts left uncommitted whose schematic git has: each is a design beside that schematic)."""
    repo = bool(fam["repos"]); src, mg = _sources(fam); trees = fam["trees"]; why = None; _recall(fam, kind)
    # A damaged copy or repo is left out, and the others are shown. Only when nothing can be read does it say why.
    def one(s):
        try: return s[0], (_index(trees[s[0]], kind) if repo else {}, _untracked(s[0], trees[s[0]], repo, kind))
        except TROUBLE as e: return s[0], e
    with ThreadPoolExecutor(4) as ex: idx = dict(ex.map(one, src))
    blobs = {}
    for c, names in fam["repos"].items():
        try: got = _any(names, lambda n: _history(c, trees[n], [h for m, h in src if m in names] + ([mg[1]] if mg and mg[2] in names else []), kind))
        except TROUBLE as e: got = {}; idx.update({n: e for n in names if n in idx}); mg = None if mg and mg[2] in names else mg
        for p, bs in got.items():
            at = blobs.setdefault(p, {})
            for b, h in bs.items():
                if b not in at or at[b][0] < h[0]: at[b] = h
    lost = []
    try: merged = (*mg, _any(next(ns for ns in fam["repos"].values() if mg[2] in ns), lambda n: _commit(trees[n], mg[1], kind))) if mg else None
    except TROUBLE as e: merged, why, lost = None, e, [mg[0]]; mg = None
    why = next((v for v in idx.values() if isinstance(v, Exception)), why); lost += [n for n, v in idx.items() if isinstance(v, Exception)]; idx = {n: v for n, v in idx.items() if not isinstance(v, Exception)}; src = [s for s in src if s[0] in idx]
    if why and not src and not merged: raise RuntimeError("this project can't be read: " + str(why)[:200])
    paths = set(merged[3]) if merged else set()
    for ix, new in idx.values(): paths.update(ix); paths.update(new)
    alone = set()
    if repo and kind is FILES:
        # What was left uncommitted long ago is shown only where git has and had nothing of its kind in that design's folder, in any copy: so it never stands in for the
        # work that went on, and never changes what a committed design is made of. Only a layout beside a schematic git has is a design too: one beside that schematic.
        # A board in latest/ beside the committed one is the exception (_pairs): there _ahead says which of the two is newer, and for how long.
        had = {*(merged[3] if merged else ()), *blobs, *(p for ix, _ in idx.values() for p in ix)}; at = {_part_of(p) for p in had}; pcbs = {_part_of(p)[0] for p in had if p.endswith("_pcb")}
        for n, ps in _left(fam["name"], fam, list(idx)).items():
            pair = {p: None for p in ps if _pairs(p, had)}   # a board's newest save can be in latest/ alone: it counts as long as a change to the board's own file does (_ahead)
            new = {p: None for p in ps if p not in pair and ((w := _part_of(p)) not in at or p.endswith("_pcb") and w[0] not in pcbs)}
            alone.update(p for p in new if p not in paths); idx[n] = idx[n][0], {**idx[n][1], **pair, **new}
        for _, new in idx.values(): paths.update(new)
    return src, mg, idx, blobs, merged, lost, paths - alone, alone


def read(name):
    """One project: {project, designs: [...], t}. A design: {kind, name, in, main, home, t, path, ref, draft, merged, copy, who, chat, copies, more, trials, next, sheet}.
    sheet: the schematic of a later version, with t and was (when the board's own was saved), when that one is newer (_sheet). next: a trial of a board that has gone on past it (_next), when there is one. path (from home) and ref open its newest version; copy names the folder it is in when that isn't the merged one."""
    fam = families().get(name)
    if not fam: raise D.Gone("no such project")
    with _L: lk = _LOCKS.setdefault(name, threading.Lock()); c = _OUT.get(name)
    if not lk.acquire(timeout=2 if c else WAIT):   # a big repo's first read takes a while
        if c: return c[1]
        raise chipfile.Busy("this project is being read; try again in a minute")
    try:
        with _L: c = _OUT.get(name)
        if c and time.monotonic() - c[0] < 4: return c[1]
        if not all(p.is_dir() for p in fam["trees"].values()):   # a copy was deleted since the folders were looked through
            fam = families(fresh=True).get(name)
            if not fam: raise D.Gone("no such project")
        began = time.time(); repo = bool(fam["repos"]); trees = fam["trees"]; src, mg, idx, blobs, merged, lost, paths, alone = _gather(fam)
        paths = {p for p in paths if D.ALLOWED(("projects", *p.split("/")))}   # before they are grouped: a design's own files aren't named after a hidden one
        out, tries, way, folds, whole, chips = [], {}, {}, {}, {}, {}; found = group(sorted(paths), _names(fam, src, merged, idx)); later = {}
        for x in found:
            if x["fold"] and x.get("latest"): later.setdefault(x["of"], []).append(x)
        alone = {p for p in alone if D.ALLOWED(("projects", *p.split("/")))}; mixed = group(sorted(paths | alone)) if alone else []; called = {x["main"]: x for x in mixed}; again = {x["main"] for x in mixed if x["fold"] and (not x["main"].endswith("_pcb") or str(x.get("of")).endswith("_pcb"))}   # a try at a committed design (route_finish/) is no design of its own; the first layout of one is
        for x in found:   # a left one beside it can take the folder that told it apart: digital, not a second release/tt
            if x.get("in") and (y := called.get(x["main"], x)).get("in"): x["in"] = y["in"]
        for x in group(sorted(alone)):
            if not x["fold"] and x["main"] not in again: found.append({**x, "name": (y := called.get(x["main"], x))["name"] + " layout" * (x["main"].endswith(".kicad_pcb") and x["main"][:-10] + ".kicad_sch" in paths), "in": f"{y['in']}, never committed" if y.get("in") else "never committed"})
        for x in found:
            if x["fold"] and x.get("of"): tries[x["of"]] = tries.get(x["of"], 0) + 1; folds.update(dict.fromkeys(x["files"], x["of"])); x["kind"] == "board" and x["main"].endswith("_pcb") and whole.setdefault(x["of"], []).append(x); continue
            if x["fold"] and not x.get("way"): tries[None] = tries.get(None, 0) + 1; continue
            vs = _versions(x, fam, src, merged, idx, blobs)
            if not vs: continue
            if x["kind"] == "chip" and not x["fold"]: chips[x["main"]] = vs[0]["files"][x["main"]]
            if x["fold"]: way.setdefault(x["way"], []).append((vs[0]["t"], x, vs))   # nothing but trials so far: the newest stands for the design
            elif ls := [(y, ys) for y in later.get(x["main"], ()) if (ys := _versions(y, fam, src, merged, idx, blobs))]:   # a board can have two: latest/ beside it and beside its folder
                y, ys = max(ls, key=lambda l: ((_ahead(x, vs, *l, blobs) or {}).get("saved", 0), max(v["saved"] for v in l[1]))); out.append(_pair(name, x, vs, y, ys, mg, fam, blobs))
            else: out.append(_design(name, x, vs, mg, fam))
        made = tuple(d["home"] + "/" for d in out if d.get("guide", {}).get("only") and d["main"] not in alone); out = [d for d in out if not (made and d["kind"] == "cad" and d["home"].startswith(made))]   # what a guide's model is put together from
        for w, xs in way.items():
            t, x, vs = max(xs, key=lambda r: r[0]); tries[x["main"]] = len(xs) - 1; chips[x["main"]] = vs[0]["files"][x["main"]]
            ps = w.split("/"); n = len(ps) > 1 and ps[-1].lower() in SIDE and ps[-2] + " " or ""   # pll digital
            out.append(_design(name, {**x, "name": _nice(n + ps[-1])}, vs, mg, fam))
        known = {b for p, b in chips.items() if p not in alone}; out = [d for d in out if d["main"] not in alone or chips.get(d["main"]) not in known]   # a chip put out for release and never committed, byte for byte the run it came from: that one has its row
        for d in out: of = folds.get(d["main"]); d["trials"] = tries[of] - 1 if of else tries.get(d["main"], 0)   # of: the one in latest/ is the design now, and no trial
        for d in out:
            own = {d["main"], *d.get("beside", ())}; xs = [x for x in whole.get(folds.get(d["main"], d["main"]), ()) if x["main"] not in own] if d["main"].endswith("_pcb") else []
            if xs and (n := _next(name, d, xs, src, merged, idx, blobs, mg, fam)): d["next"] = n
        r = {"project": name, "title": title(name), "designs": sorted(out, key=lambda d: -d["t"]), "loose": tries.get(None, 0), "copies": len(src), "merged": mg[0] if mg else None, "repo": repo, "at": time.time(), "folds": folds, "left": sorted(lost)}   # left: what couldn't be read, so may hold a newer version
        with _L: _OUT[name] = (time.monotonic(), r)
        _sum_up(name, r["designs"], began); _put_by(name, fam, r); _remember(fam, FILES, src, mg); return r
    finally: lk.release()


NAMED = re.compile(r"(readme|goals|claude|agents|skill|licen[sc]e|changelog|contributing|conventions)\.", re.I)   # how a folder is worked in: no report
WROTE = STEP | {"bench", "benchmarks", "panel"}   # a design in one is a step on the way, but what was written there is a report
DRAWN = {"figs", "figures", "renders", "plots", "images"}   # a report's pictures, not reports


def _paper(p):
    """What a document is, from its name alone: "doc", "datasheet", "deck" (a simulation's input), or None for one the page leaves out."""
    *ps, n = p.split("/"); low = [x.lower() for x in ps]
    if not n.lower().endswith(PAPER) or n.startswith(".") or NAMED.match(n) or _fold([x for x in ps if x.lower() not in WROTE]) or DRAWN & set(low) or _skip([x for x in ps if x.lower() not in ("docs", "doc", "datasheets")]): return None
    if n.lower().endswith(".cir"): return None if any(x.endswith("snapshots") for x in low) else "deck"   # a snapshot is a copy of the inputs beside it
    return "datasheet" if "datasheets" in low else "doc"


def _saved(f):
    """When a file last changed: its last commit, or its own time when it has changes since or is in no repo (a checkout gives every file the time it was made)."""
    try:
        if not D._git(f.parent, "status", "--porcelain", "--ignored", "--", f.name).strip(): return int(D._git(f.parent, "log", "-1", "--no-show-signature", "--format=%ct", "--", f.name).split()[0])
    except (*TROUBLE, IndexError): pass
    return f.stat().st_mtime


def _sheets(tree):
    """The PDFs in a datasheets/ folder that git is told to ignore: a maker's pages are often kept out of a repo."""
    out, top = {}, tree.resolve()
    for d in itertools.islice(itertools.chain.from_iterable(tree.glob(at + "datasheets") for at in ("", "*/", "*/*/", "*/*/*/")), 60):
        try:
            ps = d.relative_to(tree).parts
            if _paper("/".join((*ps, "x.pdf"))) is None or not d.is_dir() or d.resolve() != top.joinpath(*ps): continue   # nothing through a link
            with os.scandir(d) as es: out.update({"/".join((*ps, e.name)): None for e in itertools.islice(es, 1000) if e.name.lower().endswith(".pdf") and e.is_file(follow_symlinks=False)})
        except (OSError, ValueError, RuntimeError): continue
    return out


def docs(name):
    """A project's reports, reviews and papers, newest first: {project, docs: [{name, main, kind, path, ref, copy, t}]}. The newest version of each, as read() has it for
    designs. A merged PDF opens from the branch; a text opens from a copy that holds the same, and from the branch too when none does (WORDS, _words). A merged Word file no copy holds has path None."""
    fam = families().get(name)
    if not fam: raise D.Gone("no such project")
    with _L: lk = _LOCKS.setdefault("docs:" + name, threading.Lock()); c = _DOCS.get(name)
    if not lk.acquire(timeout=2 if c else WAIT):
        if c: return c[1]
        raise chipfile.Busy("this project is being read; try again in a minute")
    try:
        with _L: c = _DOCS.get(name)
        if c and time.monotonic() - c[0] < 30: return c[1]
        src, mg, idx, blobs, merged, lost, paths, _ = _gather(fam, PAPERS)
        mine = {f for d in read(name)["designs"] for f in (*d["files"], *(p for ps in d["more"].values() for p in ps))}; out = []   # a design's own drawing is listed with the design
        for p in sorted(paths):
            if p in mine or not (kind := _paper(p)) or not D.ALLOWED(("projects", *p.split("/"))): continue
            vs = _versions({"files": [p], "main": p, "read": PAPERS}, fam, src, merged, idx, blobs)
            if not vs: continue
            v = vs[0]; d = {"name": p.rsplit("/", 1)[-1], "main": p, "kind": kind, "t": v["t"]}
            if v["merged"] and p.lower().endswith(".pdf"): d.update(path=f"projects/{mg[2]}/{p}", ref=mg[0])
            elif v["where"]: w = name if name in v["where"] else v["where"][0]; d.update(path=f"projects/{w}/{p}", **({"copy": w} if w != name else {}))
            elif p.lower().endswith(WORDS): d.update(path=f"projects/{mg[2]}/{p}", ref=mg[0])
            else: d["path"] = None
            out.append(d)
        at = {}   # which inputs have a result; each folder is read once
        for d in out:
            if d["kind"] == "deck" and d["path"] and "ref" not in d:
                f = D.HOME / d["path"]; k = f.parent
                if k not in at: at[k] = simdata.results(k, str, D.HOME / "projects")   # only whether there is one
                if f.stem in at[k]: d["result"] = True
        r = {"project": name, "docs": sorted(out, key=lambda d: -d["t"]), "left": sorted(lost)}
        with _L: _DOCS[name] = (time.monotonic(), r)
        _remember(fam, PAPERS, src, mg); return r
    finally: lk.release()


# The last list of each project is on disk too: the app is restarted several times a day, and the first read after that can take ten seconds on a busy machine.
LISTS, DAY = KEEP / "lists", 86400
FORM, _BY = 2, {}   # add one when what a list has in it changes: one of another form isn't used. test_designlist.py says when. Add one too when an update is meant to hide something: the old list shows it until the first read ends, and no test notices. Not a hash of this file: after each update the biggest page then waited 20 s for a new list, and failed


def _of(name, fam): repo = {n: str(c) for c, ns in fam["repos"].items() for n in ns}; return {"form": FORM, "name": name, "copies": {n: [str(p), repo.get(n, "")] for n, p in sorted(fam["trees"].items())}}
def _list(name, at=None): return (at or LISTS) / (hashlib.sha256(name.encode()).hexdigest()[:24] + ".json")


def _put_by(name, fam, r):
    """Writes a list down for _last(), at most once a minute, and one that is still the same every ten."""
    k = hashlib.sha256(json.dumps([_of(name, fam), {**r, "at": 0}]).encode()).digest(); was, t = _BY.get(name, (None, LONG))
    if time.monotonic() - t < (600 if k == was else 60): return
    try: LISTS.mkdir(parents=True, exist_ok=True); f = _list(name); tmp = f.with_suffix(f".{os.getpid()}.{threading.get_ident()}.tmp"); tmp.write_text(json.dumps({"of": _of(name, fam), "list": r})); tmp.replace(f); _BY[name] = k, time.monotonic()
    except OSError: pass


def _last(name):
    """The list a project had before the app was started, or None: when it is over a day old, when one of the project's copies is gone or belongs to
    another repo now, when it is of another FORM, or when it names a file that may not be shown any more. A copy made since is no reason: the read that runs finds it. Only kept() and _stand() use it, while the first read runs."""
    try:
        fam = families().get(name); d = json.loads(_list(name).read_text()) if fam else None
        if not d: return None
        now, was = _of(name, fam), {"form": 1, **d["of"]}; was.pop("code", None)   # one from before there was a FORM is of the first
        if {**was, "copies": 0} != {**now, "copies": 0} or not was["copies"].items() <= now["copies"].items() or not 0 <= time.time() - d["list"]["at"] < DAY: return None
        r = d["list"]; return r if all(D.ALLOWED(("projects", *p.split("/"))) for p in _all_of(r)) else None
    except (OSError, ValueError, KeyError, TypeError, AttributeError): return None


def kept(names, has=""):
    """read() of each project, for a page that asks again every few seconds: one read a moment ago as it was then, when the new read takes longer than
    SOON, and the new one at the next asking. Read and waited for as ever: a project never read, one whose last read failed, and one where the file
    `has` (its path in the repo) isn't in what was kept. Just after a start, what was kept is the list on disk (_last)."""
    due = {}; disk = {n: (0, r) for n in dict.fromkeys(names) if n not in _OUT and (r := _last(n))}
    with _L:
        for n in dict.fromkeys(names):
            c, b = _OUT.get(n), _BEHIND.get(n)
            if c and time.monotonic() - c[0] < 4: continue
            if not b or b[0].is_set():
                if b and b[1]: del _BEHIND[n]; continue   # it failed: read() below says why
                b = _BEHIND[n] = [threading.Event(), None]; threading.Thread(target=_behind, args=(n, b), daemon=True).start()
            due[n] = b
    end = time.monotonic() + SOON
    for n, b in due.items():
        if n in _OUT or n in disk: b[0].wait(max(0, end - time.monotonic()))
    out = []
    for n in names:
        with _L: c, b = _OUT.get(n) or disk.get(n), due.get(n)
        old = c and b and not b[0].is_set() and (not has or any(has == d["main"] or has in d["files"] or has in d.get("beside", ()) for d in c[1]["designs"]))
        out.append(c[1] if old else read(n))
    return out
SOON, _BEHIND = .6, {}


def _behind(n, b):
    try: read(n)
    except Exception as e: b[1] = e
    finally: b[0].set()


def _any(names, fn):
    """fn(name) of the first of these copies of one repo where it works: the folder of one may be damaged. Not all of them: the repo itself can be."""
    for n in names[:3]:
        try: return fn(n)
        except (RuntimeError, OSError, ValueError) as e: err = e
    raise err


def page(name, ok=lambda parts: True, r=None):
    """read() (or r, one kept) as a page gets it: without the lists only this file needs, and without anything whose name may not be shown (ok)."""
    r = r or read(name); see = lambda p: ok(p.split("/"))
    def one(d):
        d = {k: v for k, v in d.items() if k not in ("all", "at", "past")}; d["beside"] = [f for f in d.get("beside", ()) if see(d["base"] + f)]; d["files"] = [f for f in d["files"] if see(d["base"] + f)]
        d["more"] = {k: fs for k, ps in d["more"].items() if (fs := [f for f in ps if see(d["base"] + f)])}
        d["copies"] = [c for c in d["copies"] if see(c["path"])]
        for k in ("next", "sheet"):
            if d.get(k) and not see(d[k]["path"]): del d[k]
        if d.get("guide") and not see(d["guide"]["path"]): del d["guide"]
        return d
    return {**{k: v for k, v in r.items() if k != "folds"}, "left": [n for n in r["left"] if ok(["projects", *n.split("/")])], "designs": [one(d) for d in r["designs"] if see(d["path"])]}


_MET = set()
def _met(rel, c):
    """Whether a board has just turned up in latest/ beside the one at rel, which somebody has open: then new files are looked for now, and not
    within the minute _untracked() keeps its answer for. Once for each such board."""
    tree = c[0]["trees"].get(rel[len("projects/"):-len(c[1]) - 1]); n = c[1].rpartition("/")[2]
    if not tree or not n.endswith(D.KICAD): return False
    d = _twin(D.HOME / rel, tree); k = tree, f"{d}/{n}"
    if d is None or k in _MET or not (tree / k[1]).is_file(): return False
    with _L:
        if len(_MET) > 2000: _MET.clear()
        _MET.add(k); v = _NEW.get(tree)
        if v and k[1] not in v[1]: del _NEW[tree]; return True
    return False


def newer(rel, ref=""):
    """Whether the version at a path (and ref) is the design's newest: None while that isn't known yet, {} when it is, else the newest one as
    _open() names it, with t, draft and title. A file beside the design (a trial) is no version of it: then it is the design, with
    its name as `of`, and ahead when the work has gone on in it (_next); on the design itself that one is told as {"next": ...}. The board of its name in latest/ is a version (_pair). It never waits: an open viewer asks every few seconds, and a read older than AGAIN goes on behind."""
    c = canon(rel, soon=True)
    if not c: return {}
    n = c[0]["name"]; met = not ref and _met(str(rel).strip("/"), c)
    with _L:
        now = time.monotonic(); k = _OUT.get(n); due = met or (not k or now - k[0] > AGAIN) and now - _READS.get(n, LONG) > AGAIN
        if due: _READS[n] = now
    if due: threading.Thread(target=_quietly, args=(n,), daemon=True).start()
    if not k: return None
    d = next((d for d in k[1]["designs"] if c[1] == d["main"] or c[1] in d["all"] or c[1] in d.get("beside", ())), None)
    give = lambda d: {k: d[k] for k in ("path", "ref", "merged", "copy", "who", "chat", "t", "draft", "title", "rev") if k in d}
    done = lambda: {"next": give(d["next"])} if d.get("next") else {}
    its = lambda d: d["base"] + next((f for f in d["files"] if f.rsplit("/", 1)[-1] == c[1].rsplit("/", 1)[-1]), d["main"])   # a sheet opens its own sheet there
    if not d:
        of = k[1]["folds"].get(c[1]); d = next((d for d in k[1]["designs"] if of and of in (d["main"], *d["all"])), None)
        if not d: return {}
        return {**give(d), "of": d["name"], "path": its(d), **({"ahead": True} if d.get("next") and d["next"]["main"] == c[1] else {})}
    copy = str(rel).strip("/")[len("projects/"):-len(c[1]) - 1]
    b = d.get("beside", {}).get(c[1])
    if b: return done() if (b["merged"] if ref else copy in b["at"]) else {**give(d), "path": its(d), "same": (d.get("ref", ""), d["base"]) == (ref, f"projects/{copy}/")}   # same: in this very copy, so in its list of revisions too (_twin)
    if d["merged"] if ref else copy in d["at"] or copy in d["past"]: return done()   # past: saved later than the merged one, then left (STALE); opened on purpose, it stays
    return give(d)
AGAIN = 15


def _quietly(n):
    try: read(n)
    except Exception: pass   # the next question asks again


# ---------- a file sent in a post, and the design it is a version of ----------

_SENT = {"on": 0, "todo": {}, "busy": set(), "got": {}, "in": {}, "held": set(), "ask": threading.Lock()}   # on: how many workers run; todo: {group: [when it may be looked at, [(key, file)]]}; got: {(file, conversation): (when, answer)}; in: {content: (until when that holds, the projects that have it)}; held: the projects a worker is in
WORKERS, MOST = 4, 600
def sent(rel, f, th):
    """The design a file in a post is a version of, {} when there is none, None while that isn't known yet: {project, title, design, kind, main, path, ref, is, now, left}.
    path and ref open the same file in the newest version. is: "newest"; "older", with rev unless it is too far back to be listed; "other", a version from another
    branch or copy, or from before the design was moved; "trial"; or "name", when only the file's name is the same. left: the copies that couldn't be read, so may hold
    a newer one. It never waits: files are looked up behind the asking, and again after AGAIN."""
    k = rel, th
    with _L:
        c = _SENT["got"].get(k); first = False
        if k not in _SENT["busy"] and len(_SENT["busy"]) < MOST and not (c and time.monotonic() - c[0] < AGAIN):
            g = th or k; first = g not in _SENT["todo"]; _SENT["busy"].add(k); _SENT["todo"].setdefault(g, [0, []])[1].append((k, f))
        start = bool(_SENT["todo"]) and _SENT["on"] < (WORKERS if first else 1); _SENT["on"] += start
    if start:
        try: threading.Thread(target=_sender, daemon=True).start()
        except RuntimeError:   # no thread to be had just now: the next asking tries again
            with _L: _SENT["on"] -= 1
    return c[1] if c else None


class _Later(Exception): """Another worker is in that project: the file waits its turn, and the worker goes on with others."""


def _sender():
    """One worker. It takes the files of one conversation at a time (a file with none by itself), and only one worker is in a project, so that a slow one holds up nobody else."""
    while True:
        with _L:
            now = time.monotonic(); g = next((g for g, x in _SENT["todo"].items() if x[0] <= now), None)
            if g is None and not _SENT["todo"]: _SENT["on"] -= 1; return
            fs = _SENT["todo"].pop(g)[1] if g is not None else []
        late, near = [], None
        for k, f in fs:
            try:
                if near is None: near = of_chat(k[1]) if k[1] else []
                a = _whose(f, near)
            except _Later: late.append((k, f)); continue
            except Exception: a = None   # what was known before stands, and it is asked again
            with _L:
                old = _SENT["got"].get(k); _SENT["busy"].discard(k)
                if len(_SENT["got"]) > 2000: _SENT["got"].clear()
                if a is not None or old: _SENT["got"][k] = (time.monotonic(), old[1] if a is None else a)
        if late:
            with _L: x = _SENT["todo"].setdefault(g, [0, []]); x[0] = time.monotonic() + .2; x[1] += late
        if not fs or late: time.sleep(.05)


def _in(n, fn):
    """fn(the project), by one worker at a time. None when it can't be read, or went while it was."""
    with _L:
        if n in _SENT["held"]: raise _Later
        _SENT["held"].add(n)
    try: return fn(read(n))
    except (*TROUBLE, D.Gone): return None   # chipfile.Busy too: the next asking finds it read
    finally:
        with _L: _SENT["held"].discard(n)


def _whose(f, near):
    """sent()'s answer for one file: by its content in the projects of its conversation (near), then in every repo, and by its name only in the first."""
    try: b = D._blob_id(f); some = f.stat().st_size > 0   # an empty file has the content of every other
    except OSError: return {}
    a = some and (_best(near, f.name, b) or _best(_where(b), f.name, b))
    if a: return a
    hits = [x for n in near for x in [_in(n, lambda r: _named(r, f.name))] if x]
    return hits[0][1] if len(hits) == 1 and hits[0][1] else {}


def _best(names, name, b):
    """The answer from the project this content fits best. None when none has it, or two have it equally well: then nothing says which one was sent."""
    names = names[:8]
    with _L:
        if _SENT["held"].intersection(names): raise _Later   # before the others are looked through for nothing
    hits = [h for n in names for h in [_in(n, lambda r: _version(r, name, b))] if h]; top = min((h[0] for h in hits), default=0); hits = [a for w, a in hits if w == top]
    return hits[0] if len(hits) == 1 else None


def _where(b):
    """The projects with a repo that holds this content, the ones worked on last first. Every repo is asked once for all the files waiting."""
    with _SENT["ask"]:
        with _L: c = _SENT["in"].get(b); fs = [f for _, x in _SENT["todo"].values() for _, f in x][:200]
        if c and c[0] > time.monotonic(): return c[1]
        new = {b}
        for f in fs:
            try: new.add(D._blob_id(f))
            except OSError: pass
        have, all_ = _having(new); end = time.monotonic() + (300 if all_ else 30)
        with _L:
            if len(_SENT["in"]) > 2000: _SENT["in"].clear()
            _SENT["in"].update({x: (end, have.get(x, [])) for x in new})
        return have.get(b, [])


def _having(blobs):
    """({content: [the projects with a repo that holds it]}, whether every repo answered)."""
    fams = families(); known = _summary(); jobs = [(n, [f["trees"][m] for m in names]) for n, f in fams.items() for names in f["repos"].values()]; data = "".join(b + "\n" for b in sorted(blobs)).encode()
    def one(job):
        try: return job[0], [l.split()[0] for l in _any(job[1], lambda tree: D._git(tree, "cat-file", "--batch-check", "--buffer", data=data, timeout=5)).decode().splitlines() if l.split()[1:2] == ["blob"]]
        except TROUBLE: return job[0], None
    out, all_ = {}, True
    with ThreadPoolExecutor(4) as ex:
        for n, bs in ex.map(one, jobs):
            all_ = all_ and bs is not None
            for b in bs or (): out.setdefault(b, set()).add(n)
    return {b: sorted(ns, key=lambda n: -(known.get(n) or {"t": 0})["t"]) for b, ns in out.items()}, all_


def _version(r, name, b):
    """(how well it fits, the answer): which version of which design in a project (read()) has this content. The lower the better: a file of that name in a design,
    one in a trial or a folder since moved, then the same under another name. The answer is None when two designs have it equally well; all is None when none has."""
    put = {}   # {path: [when this content was put there, commit, title]}
    for c in (families().get(r["project"]) or {"repos": ()})["repos"]:
        with _L: h = _HIST.get(c)
        for p, bs in (h["blobs"] if h else {}).items():
            if b in bs and (p not in put or put[p][0] < bs[b][0]): put[p] = bs[b]
    base = lambda p: p.rsplit("/", 1)[-1]; kind = lambda p: os.path.splitext(p)[1].lower()
    def how(d, p):
        """(0 newest, 1 older, 2 other, p, what to say) of file p of design d, or None when it never had this content."""
        f, ref = D.HOME / (d["base"] + p), d.get("ref", "")
        if p in d["files"] and D.content(f, ref) == b: return 0, p, "newest", {}
        c = (p in d["files"] or p in d.get("beside", ())) and p in put and D.made(f, b, ref)
        if c: return 1, p, "older", {"rev": {x: c[x] for x in ("rev", "n", "t", "title")}}
        if p in put: return 2, p, "older" if (_before(f, ref, put[p][1]) if p in d["files"] else p in d.get("beside", ()) and put[p][0] < d["t"]) else "other", {"t": put[p][0]}
        for o in d["copies"]:   # not committed there yet
            if not o["merged"] and D.content(D.HOME / "projects" / (o.get("copy") or r["project"]) / p) == b: return 2, p, "other", {"t": o["t"]}
    for w, mine in ((0, lambda p: base(p) == name), (2, lambda p: base(p) != name and kind(p) == kind(name) and p in put)):
        hits = [(d, min(hs, key=lambda h: h[0])) for d in r["designs"] if (hs := [h for p in d["all"] if mine(p) and (h := how(d, p))])]
        if hits: d, (_, p, i, more) = hits[0]; return w, _said(r, d, p, i, **more) if len(hits) == 1 else None
        for p, v in sorted(put.items(), key=lambda x: -x[1][0]):
            if not mine(p): continue
            of = r["folds"].get(p); d = next((d for d in r["designs"] if of and of in d["all"]), None)
            if d: return w + 1, _said(r, d, next((q for q in d["files"] if base(q) == base(p)), d["main"]), "trial", t=v[0])
            a = _named(r, base(p))
            if a and a[1]: return w + 1, {**a[1], "is": "other", "t": v[0]}   # it was moved to another folder since


def _before(f, ref, commit):
    """Whether a commit is in the past of a design with more revisions than are listed: then its content is an older one, though it has no number."""
    try:
        if len(D.commits(f, ref)) < D.MAX_REVS: return False
        repo, _, head = D._at(f, ref); D._git(repo, "merge-base", "--is-ancestor", commit, head); return True
    except TROUBLE: return False


def _named(r, name):
    """(0, the answer) when a design of this project has a file of this name, (0, None) when two have, None when none has."""
    hits = [(d, p) for d in r["designs"] for p in d["files"] if p.rsplit("/", 1)[-1] == name]
    return (0, _said(r, *hits[0], "name") if all(d is hits[0][0] for d, _ in hits) else None) if hits else None


def _said(r, d, p, how, **more):
    """sent()'s answer for file p of design d."""
    p = p if p in d["files"] else d["main"]; path, ref = d["base"] + p, d.get("ref", ""); s = D.state(D.HOME / path, ref)
    return {"project": r["project"], "title": r["title"], "design": d["name"], "kind": d["kind"], "main": d["path"], "path": path, "ref": ref, "is": how, **more, "left": r["left"], "now": {**{k: s[k] for k in ("n", "rev", "draft", "title", "who") if k in s}, "t": s["t"] if s["draft"] else s.get("saved") or s["t"]}}


# ---------- what the pages ask (dash.py's GET /api/cad/<what>) ----------
SHOWN = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".pdf"}   # sent as they are; an SVG is drawn too, but its text goes through dash.py's redaction
BRIEF = ("kind", "name", "in", "main", "path", "ref", "merged", "copy", "who", "chat", "t", "draft", "title", "rev", "next", "guide")


WORDS, WORDS_MAX = (".md", ".cir"), 512 * 1024   # merged texts that open from the branch (_words), cut where dash.py cuts a file on disk


def is_design(name): return name.lower().endswith((*EXTS, ".iges", ".igs", ".brep", ".wrl", ".vrml")) or SPAR.search(name) is not None


def find(arg, ok, real, also=()):
    """The design file a page names with path= and ref=: on disk as real() allows, or for a merged one its path in a copy real() allows.
    The folders as last read will do for that: a page of twelve pictures walked them all twelve times (2027-01-01). That one needn't be in the folder: it is read from git. A set of Gerbers that stands by itself is one too (gerber.is_set). also: other endings that will do."""
    rel = arg("path").strip("/")
    if ".." in rel.split("/"): raise D.Gone("no such design")
    if not arg("ref"): f = real(rel); f = f if f and f.is_file() else None
    else:
        c = canon(rel, soon=True) if ok(rel.split("/")) else None; copy = real(rel[:-len(c[1]) - 1]) if c else None
        f = D.HOME / rel if copy and copy.is_dir() else None
    if not f or not (is_design(f.name) or gerber.is_set(f, bool(arg("ref"))) or also and f.name.lower().endswith(also)): raise D.Gone("no such design")
    return rel, f


def files(ds, ok, real):
    """[(file, ref)] of these designs as they open, without the ones that may not be shown."""
    if not real: return []
    out = []
    for d in ds:
        try: rel, f = find(lambda k: d.get(k) or "", ok, real)
        except (LookupError, OSError, RuntimeError, ValueError): continue
        out.append((f, d.get("ref") or ""))
    return out


def _now(f, ref, rev):
    """The state that goes with a drawing of the newest version: None with an older one, or when git can't say. The file is there all the same, and
    the page's own question for its state says what is wrong."""
    try: return None if rev else D.state(f, ref)
    except (D.Busy, D.S.NoBox): return None


def _stand(s, rel, ref, ok, real):
    """A state (D.state, _now), and with a board or its schematic whose newest schematic is in another version (_sheet): that one as sheet, and a sig that changes with it
    too. As the project was last read: an open viewer asks every few seconds. Only for the version that opens: an older copy somebody went back to keeps its own.
    Just after a start that is the list on disk (_last), for a board nobody saved since; the read newer() starts corrects it."""
    c = canon(rel, soon=True) if s and rel.endswith((".kicad_pcb", ".kicad_sch")) else None
    with _L: k = _OUT.get(c[0]["name"]) if c else None
    if c and not k: r = _last(c[0]["name"]); k = (0, r) if r and s["t"] <= r["at"] else None
    sh = k and next((d["sheet"] for d in k[1]["designs"] if d.get("sheet") and d["path"][:-10] == rel[:-10] and d.get("ref", "") == ref), None)
    if not sh: return s
    try: its = D.state(find(lambda k: sh.get(k) or "", ok, real)[1], sh.get("ref", ""))
    except (LookupError, OSError, RuntimeError, ValueError): return s   # it can't be read, or not be shown: the board's own
    return {**s, "sig": hashlib.sha256((s["sig"] + its["sig"]).encode()).hexdigest()[:16], "settled": s["settled"] and its["settled"], "sheet": sh}


def _told(s, ok):
    """sent()'s answer as one page may have it: None when there is none for it. unsure: a copy it may know of couldn't be read, so what is called the newest may not be."""
    if not s or not ok(s["path"].split("/")) or not ok(s["main"].split("/")): return None
    return {**{k: v for k, v in s.items() if k != "left"}, **({"unsure": True} if any(ok(["projects", *n.split("/")]) for n in s["left"]) else {})}


def _words(arg, ok, real, clean):
    """A merged report or simulation input as text, for one no copy here holds: what dash.py's kb_open says of a file on disk, redacted the same way. The file itself is never sent."""
    if not arg("ref"): raise D.Gone("no such file")
    rel, f = find(arg, ok, real, WORDS)
    if not f.name.lower().endswith(WORDS): raise D.Gone("no such file")
    b = D.S.data(D.at(f, "", arg("ref")), WORDS_MAX + 1, root=D.S.CACHE)
    if b"\0" in b[:8192]: return {"path": rel, "name": f.name, "type": "binary"}
    return {"path": rel, "name": f.name, "type": "md" if f.suffix.lower() == ".md" else "text", "text": clean(b[:WORDS_MAX].decode(errors="replace")), "truncated": len(b) > WORDS_MAX}


def serve(what, arg, ok, real, cad, clean=None):
    """The answer to one question of the viewer's or the list's: something to send as JSON, or a Path to send as a file. arg(name): the
    page's words. ok, real: dash.py's own rules for which names and files may be shown. cad: cad.py. clean: its redaction."""
    if what == "projects": r = projects(); return {**r, "projects": [p for p in r["projects"] if ok(["projects", *p["project"].split("/")]) and ok(p["newest"]["path"].split("/"))]}
    if what == "designs" and arg("deck"):   # the result of a simulation's input, kept beside it or in its board's reports/, {} when there is none
        f = real(arg("deck")); r = simdata.results(f.parent, clean, (D.HOME / "projects").resolve()).get(f.stem) if f and f.suffix.lower() == ".cir" else None
        rel = os.path.normpath(arg("deck").strip("/").rpartition("/")[0] + "/" + r["file"]) if r else ""; g = real(rel) if r else None
        made = lambda f: min(_saved(f), f.stat().st_mtime)   # one saved, run and then committed wasn't changed after the run; a checkout made since is no change either
        return {**r, "file": g.name, "path": rel, "older": made(f) > made(g) + 60} if g else {}
    if what == "designs" and arg("docs"):   # a project's reports and papers, asked apart from its designs: the first read of a big repo takes seconds
        r = docs(arg("project")); return {**r, "docs": [d for d in r["docs"] if ok(["projects", *d["main"].split("/")]) and ok((d["path"] or "projects").split("/"))], "left": [n for n in r["left"] if ok(["projects", *n.split("/")])]}
    if what == "designs":
        chat = lambda: arg("thread") if arg("thread") and of_chat(arg("thread"), 1) else ""   # a chat that works in no project, or that there isn't, tells nothing: its files are looked up once for all of those
        if arg("brief") and arg("paths"):   # the files on a chat's cards (paths, one a line): sent's answer for each, {} while it is still being looked up
            out, th, cards = [], chat(), []
            for p in arg("paths").split("\n")[:40]:
                try: rel, f = find(lambda k: p if k == "path" else "", ok, real)
                except D.Gone: out.append({"sent": None}); continue
                if not is_design(f.name): out.append({"sent": None, "set": True}); continue
                cards.append((f, ""))
                s = sent(rel, f, th) if rel.startswith("files/") else {}
                out.append({} if s is None else {"sent": _told(s, ok)})
            warm.soon(cards[-6:], first=True); return {"files": out}   # the newest cards of a chat somebody has on the screen
        if arg("path").strip("/").startswith("files/"):   # a file in a post: the project it comes from, and what version of the design it is
            rel, f = find(arg, ok, real)
            if not is_design(f.name): return {"sent": None, "set": True}
            s = sent(rel, f, chat())
            if s is None: return None   # still being looked up
            s = _told(s, ok)
            if not s or arg("brief"): return {"sent": s}
            r = page(s["project"], ok); return {**r, "open": next((i for i, d in enumerate(r["designs"]) if d["path"] == s["main"]), None), "sent": s}
        if arg("thread"):   # beside a chat: the newest designs of the projects its agents work in, then of those its posts link to (paths, one a line)
            out = []; names = of_chat(arg("thread"), 3)
            for p in (arg("paths") or "").split("\n")[:12]:
                c = canon(p) if p and ok(p.strip("/").split("/")) else None
                if c and c[0]["name"] not in names: names.append(c[0]["name"])
            for n, r in zip(names[:4], kept(names[:4])):
                r = page(n, ok, r)
                if r["designs"]: out.append({**{k: r[k] for k in ("project", "title")}, "n": len(r["designs"]), "designs": [{k: d[k] for k in BRIEF if k in d} for d in r["designs"][:12]]}); warm.soon(files(r["designs"][:2], ok, real), first=True)
            return {"projects": out}
        c = canon(arg("path")) if arg("path") else None
        if arg("path") and not c and families(fresh=True): c = canon(arg("path"))   # a project made since the folders were last looked at
        if arg("path") and not c: raise D.Gone("that file is in no project")
        n = c[0]["name"] if c else arg("project"); r = page(n, ok, kept([n], c[1] if c else "")[0])
        warm.soon(files(r["designs"][:warm.PER], ok, real), first=True)   # one of these is opened next
        if c: r["open"] = next((i for i, d in enumerate(r["designs"]) if c[1] == d["main"] or c[1] in d["files"] or c[1] in d["beside"]), None)
        return r
    if what == "file" and arg("text"): return _words(arg, ok, real, clean)
    rel, f = find(arg, ok, real); ref, rev = arg("ref"), arg("rev")
    if not is_design(f.name) and what not in ("thumb", "state", "history", "gerbers", "file"): raise D.Gone("no such design")
    if what == "thumb": return thumb.get(rel, f, ref, D, cad)   # None while it is being drawn
    if what in ("pcb", "sch", "model3d") and not rev: warm.opened(f, ref)
    now = lambda: D.at(f, rev, ref, models=what == "model3d") if rev or ref else f
    stand = lambda: _stand(_now(f, ref, rev), rel, ref, ok, real)
    if what == "state":
        doc = arg("doc")[5:].strip("/") if arg("doc").startswith("path:") else rel   # a sheet's comments are its board's
        if not ok(doc.split("/")): raise D.Gone("no such design")
        notes = cad.notes_mtime(notes_doc(doc, cad))
        if arg("only") == "notes": return {"notes": notes}   # a file in a post never changes, but its comments are answered
        new = newer(rel, ref)
        return {**_stand(D.state(f, ref), rel, ref, ok, real), "newest": new if not new or ok((new.get("next") or new)["path"].split("/")) else {}, "notes": notes, **({"fab": _fab(arg, ok, real)} if arg("fab") else {})}
    if what == "history": return D.history(f, ref)
    if what == "stock": return _stock(rel, f, ref, ok, real) if not rev else {}   # what could be bought when somebody last looked: about the board as it is now
    if what == "file" and arg("save"): return {"save": now(), "name": f.name}   # to keep: dash.py sends it, by the rules every download has
    if what == "file":
        if f.suffix.lower() not in SHOWN | {".svg"}: raise ValueError("that kind of file isn't shown this way")
        return now()
    if what == "model3d" and arg("ray") and f.suffix == ".kicad_pcb": return cad.pcb_ray(now(), arg("key"), arg("who"), arg("ray"), int(arg("step") or 1))   # that look, ray-traced
    if what == "model3d" and arg("real") and arg("last") and f.suffix == ".kicad_pcb" and not rev: return cad.real_last(f, ref, arg("key"))
    if what == "model3d" and arg("real") and f.suffix == ".kicad_pcb": return cad.pcb_real(now())   # what its Real look is drawn with
    keep = not rev and not rel.startswith("files/")   # a revision, or a file in a post, is never saved again
    if what == "model3d" and f.suffix == ".kicad_pcb":
        st = stand(); g = now(); r = (cad.glb_last(f, ref, g) or cad.glb_first(g)) if keep and arg("last") else cad.pcb_glb(g)
        if keep and not r.get("older"): cad.drawn(f, ref, r["key"], "3d")
        return {**r, "design": st, "rev": rev or None}
    if what == "model3d": st = stand(); return {**cad.model3d(now()), "marks": None if rev or ref else cad.marks3d(f), "design": st, "rev": rev or None}
    if what in ("layout", "series"):   # a chip's shapes; a simulation's traces, from x0 to x1
        st = stand(); g = now()
        if what == "layout": r = chipfile.layout(g, cad)
        else: r = simdata.series(g, *_span(arg), int(arg("points") or 2000), cad=cad, table=int(arg("table")) if arg("table") else None, pick=[int(i) for i in arg("pick").split(",") if i] if arg("pick") else None)
        return {**r, "design": st, "rev": rev or None}
    if what == "diff":   # what changed from revision a to b, or to the newest
        a, b = (D.at(f, v, ref) if v or ref else f for v in (arg("a"), arg("b")))
        if f.name.lower().endswith(chipfile.SUFFIX): return chipfile.diff(a, b, cad)
        if simdata.kind(f.name): return simdata.diff(a, b, cad)
        raise ValueError("two of these can't be compared here")
    if what in ("gerbers", "gercheck") and f.name.endswith(".kicad_pcb"):   # the files a board is made from, and whether they are what the board gives today
        st = stand(); r = gerber.view(rel, f, ref, rev, bool(arg("now")), D, cad, chipfile, ok, real) if what == "gerbers" else gerber.check(rel, f, ref, rev, D, cad, chipfile, ok, real)
        return {**r, "design": st, "rev": rev or None}
    if what == "order" and f.name.endswith(".kicad_pcb"): return gerber.order(rel, f, ref, rev, bool(arg("now")), bool(arg("save") or arg("ready")), D, cad, chipfile, ok, real)   # the files to order a board with, to download
    if what == "gerbers" and not is_design(f.name): st = stand(); return {**gerber.alone(rel, f, ref, rev, arg("in"), D, cad, chipfile, ok, real), "design": st, "rev": rev or None}
    want = {"pcb": (".kicad_pcb",), "sch": (".kicad_sch",), "checks": (".kicad_pcb", ".kicad_sch")}.get(what)
    if not want or not f.name.endswith(want): raise D.Gone("no such KiCad file")
    st = stand(); g = now()   # the state is taken before drawing: a save in the middle leaves the viewer one behind, and it asks again
    newest = f.suffix == ".kicad_sch" and not arg("own") and (st or {}).get("sheet"); own = g   # own: the schematic beside the board, asked for by name
    if newest: g = find(lambda k: newest.get(k) or "", ok, real)[1]; g = D.at(g, "", newest["ref"]) if newest.get("ref") else g
    if what == "checks": r = cad.pcb_drc(g) if g.name.endswith(".kicad_pcb") else cad.sch_erc(g)
    elif what == "pcb":
        r = arg("have") and cad.pcb_same(g, rel, arg("have")) or keep and arg("last") and cad.pcb_last(f, ref, g, rel, arg("have")) or cad.pcb(g, rel)
        if keep and not r.get("older"): cad.drawn(f, ref, r["sha"])
    else: r = cad.sch(g, rel); r = {**r, "pcb": cad.sch_board(own, rel)} if newest else r
    return {**r, "design": st, "rev": rev or None}


def _fab(arg, ok, real):
    """The mark of the Gerbers kept with the board an open Gerbers tab asks about, "" when there are none: another mark, and the tab reads them again."""
    try: rel, f = find(lambda k: arg("fab") if k == "path" else arg(k), ok, real); got = gerber.stored(rel, f, arg("ref"), "", D, ok, real) if f.name.endswith(".kicad_pcb") else None
    except (LookupError, OSError, RuntimeError, ValueError): return ""
    return got["sig"] if got else ""


def _maker(r):
    """Who makes a line's part, as JLC or else LCSC names them; "" when the part there is another one than the board's."""
    if r.get("status") == "mismatch": return ""
    return next((b.strip()[:80] for x in (r.get("jlc"), r.get("lcsc_record")) if isinstance(x, dict) and isinstance(b := x.get("brand"), str) and b.strip()), "")


STOCK, STOCK_MAX = "reports/stock_check.json", 4 << 20
def _stock(rel, f, ref, ok, real):
    """What JLC could sell of a board's parts when pcb-flow's stock_check.py last asked: {at, boards, rows: [{lcsc, status, available, need, why, maker}]}, {} when
    nobody has. Its file is in the folder over the board's or beside it, and is read where the board is: on disk, or with ref from the merged branch,
    which the folder needn't have checked out."""
    here = rel.rpartition("/")[0]; repo, folder, tip = D._at(f, ref) if ref else (None, "", None)
    if rel.startswith("files/") or ref and not tip: return {}
    for up in (1, 0):
        d, _, tail = here.rpartition("/") if up else (here, "", ""); p = f"{d}/{STOCK}"
        if not d or not ok(p.split("/")): continue
        try:
            if ref:
                if up and not folder: continue   # over the repo's top
                q = (folder.rpartition("/")[0] if up else folder); q = f"{q}/{STOCK}" if q else STOCK
                got = D._ls(repo, tip, [q]).get(q)
                if not got or got[1] > STOCK_MAX: continue
                text = D._git(repo, "cat-file", "blob", got[0])
            else:
                x = real(p)
                if not x or not x.is_file() or x.stat().st_size > STOCK_MAX: continue
                with D.S.src(x) as s: text = s.read(STOCK_MAX)
            j = json.loads(text); rows = j.get("rows") if isinstance(j, dict) else None
        except (D.Busy, OSError, ValueError, RuntimeError): continue
        if isinstance(rows, list): return {"at": j.get("checked_at"), "boards": j.get("boards"), "rows": [{**{k: r.get(k) for k in ("lcsc", "status", "available", "need", "why")}, "maker": _maker(r)} for r in rows if isinstance(r, dict)]}
    return {}


def _span(arg):
    """x0 and x1 as numbers, None for the ends."""
    return tuple(float(v) if v else None for v in (arg("x0"), arg("x1")))


def notes_doc(rel, cad):
    """The name a design's comments are kept under in cad.py, the same for all its copies (doc_of). Ones made when each copy had its own are taken over."""
    doc = doc_of(rel)
    if cad.notes_mtime(doc) or time.monotonic() - _TOOK.get(doc, LONG) < 60: return doc
    olds = [o for o in docs_of(rel) if o != doc and cad.notes_mtime(o)]
    if olds: cad.notes_take(doc, olds)
    if len(_TOOK) > 2000: _TOOK.clear()
    _TOOK[doc] = time.monotonic(); return doc
_TOOK = {}


def _waves(base, files, most=40):
    """Waves (.vcd, .raw, .sNp) beside these files that aren't among them."""
    out = []
    for at in sorted({f.rpartition("/")[0] for f in files})[:20]:
        try: out += [p for e in os.scandir(base / at) if (e.name.lower().endswith((".vcd", ".raw")) or SPAR.search(e.name)) and e.is_file(follow_symlinks=False) and (p := f"{at}/{e.name}" if at else e.name) not in files]
        except OSError: pass
    return sorted(out)[:most]


def _design(name, x, vs, mg, fam):
    v = vs[0]
    if x["kind"] == "cad": x = {**x, "main": _fits(x, [name, *v["where"], *fam["trees"]])}
    d = {k: x[k] for k in ("kind", "name", "in", "home", "main") if k in x}
    d["name"] = d["name"].strip(", ") or _nice(title(name))   # a model at the top of the folder goes by the project's name
    d.update(_open(name, x, v, mg, fam), t=v["t"], draft=v["draft"] and bool(fam["repos"]), title=v["title"], rev=v["rev"], all=x["files"], at=v["where"], past=[n for o in vs if o["t"] > v["t"] for n in o["where"]])
    d["base"] = d["path"][:-len(x["main"])]; there = lambda ps, most: [p for p in ps if p in v["has"]][:most]   # what goes with it in the version that opens; a path is base + one of these
    d["files"] = there(x["files"], 80); d["more"] = {k: f for k, ps in x["more"].items() if (f := there(sorted(ps), 40))}
    if not d.get("ref"):   # a run's waves, which git is mostly told to ignore, are there to look at all the same
        for fs in (d["files"] if x["kind"] == "sim" else None, d["more"].get("results")):
            if fs: new = _waves(D.HOME / d["base"], fs); fs += new; d["all"] = [*d["all"], *new]
    if x["kind"] == "cad" and len({_stem(f) for f in d["files"]}) > 1 and _whole(_stem(x["main"]), x["home"].rsplit("/", 1)[-1]) == 3: d["part"] = _stem(x["main"])   # no model of the whole: it opens on this part
    if x["kind"] == "cad" and (g := (D.HOME / d["path"]).with_name(_stem(x["main"]) + ".guide.json")).is_file():   # its assembly steps, a row of their own (project.js); only: the folder is there for the guide alone
        only = x["home"].rsplit("/", 1)[-1].lower() == "guide"
        try: called = str(json.loads(g.read_text()).get("title") or "").strip()[:80]
        except (OSError, ValueError, AttributeError): called = ""
        d["guide"] = {"path": d["path"].rpartition("/")[0] + "/" + g.name, "t": g.stat().st_mtime, "only": only, "name": called or d["name"]}
        if only: d["name"] = d["guide"]["name"]; d.pop("in", None)   # "guide" says nothing
    if x["kind"] == "board" and (o := _sheet(x, v)): d["sheet"] = {**_open(name, {**x, "main": x["main"][:-10] + ".kicad_sch"}, o[0], mg, fam), "t": o[1], "was": o[2]}   # the newer schematic, which the schematic tab opens (_stand)
    if mg and not v["merged"]: d["gone"] = not any(o["merged"] for o in vs)   # never merged
    d["copies"] = [{**_open(name, o.get("x", x), o, mg, fam), "t": o["t"], "draft": o["draft"], "title": o["title"], **({"dir": o["dir"]} if o.get("dir") else {})} for o in vs[1:7]]; d["n_copies"] = len(vs)
    return d


def _fits(x, trees):
    """The main model, or when that one is too big to be shown, the best of the smaller ones: the same part first."""
    def size(p):
        for n in dict.fromkeys(trees):
            try: return (D.HOME / "projects" / n / p).stat().st_size
            except OSError: pass
        return 0
    if size(x["main"]) <= BIG: return x["main"]
    small = [p for p in x["files"][:200] if size(p) <= BIG]; one = [p for p in small if _stem(p) == _stem(x["main"])]
    return _main(one or small, "") if small else x["main"]


def _open(name, x, v, mg, fam):
    """How to open one version: {path, ref, merged, copy, who, chat}. A merged one is opened from the branch, so the viewer moves on with it."""
    if v["merged"]: return {"path": f"projects/{mg[2]}/{x['main']}", "ref": mg[0], "merged": True, **(D._who_in([f"projects/{n}/{x['main']}" for n in fam["trees"]], v["t"]) or {})}
    w = name if name in v["where"] else max(v["where"], key=lambda n: ((D._touched("projects/" + n) or [(0,)])[-1][0], n))
    return {"path": f"projects/{w}/{x['main']}", "merged": False, **({"copy": w} if w != name else {}), **(D._who(D.HOME / "projects" / w / x["main"], None, v["t"]) or {})}
