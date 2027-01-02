"""A design's revisions for the side panel's viewers (web/js/preview/cad.js): what is newest, what changed, and any past one.

A design is a KiCad board with its project, its rules and the schematic sheets it is made of, in its folder and in others (shownfile.py's sheets()),
or any other file (a model, a chip layout, a result) by itself. Its revisions are the git commits that touched those files, numbered from 1; files saved since the last commit are
the newest revision too, marked as a draft. ref="origin/main" reads the merged design instead of the files in the folder (designlist.py).
A past revision is written from git's own objects into the drawing cache, and cad.py draws it like any other file. Nothing here
writes in the design's folder or its repo, and git runs no program the repo names: no filter, text converter, hook, monitor,
signature check or fetch. dash.py loads this on first use (designs_mod()) and serves /api/cad/state, /api/cad/history and rev=.

For an agent, the comments someone pinned on a design in the viewer (cad.py keeps them) and an answer to one:
    designs.py comments BOARD.kicad_pcb [--all]            the ones sent and still open (--all: finished ones too), and the parts ticked as had or soldered
    designs.py answer BOARD.kicad_pcb 3 [--fixed] < words  an answer under comment 3. --fixed: it is fixed in the design as saved now
"""
import hashlib, importlib.util, json, os, re, shutil, stat, subprocess, sys, tempfile, threading, time
from pathlib import Path


def _shown():
    """shownfile.py, one copy for the whole page: how a file an agent may have written is opened."""
    if "shownfile" not in sys.modules:
        s = importlib.util.spec_from_file_location("shownfile", Path(__file__).resolve().with_name("shownfile.py")); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); sys.modules["shownfile"] = m
    return sys.modules["shownfile"]


S = _shown()

CACHE = Path(os.environ.get("HIVE_CAD_CACHE") or Path.home() / ".cache" / "hive-cad")
KICAD = (".kicad_pcb", ".kicad_sch", ".kicad_pro", ".kicad_dru")
TABLES = ("fp-lib-table", "sym-lib-table")
AUTO = ("auto backup", "sync")   # what a timer's commit says: no words of anyone's, so none are shown
MAX_REVS = 400          # the newest ones listed
MAX_FILE = 64 << 20     # one KiCad file
MAX_ALL = 256 << 20     # all of a revision's together, and the one file of any other design (simdata.py reads as much)
MAX_FILES = 400
KEEP = 8                # past revisions kept written out; the drawings themselves stay in cad.py's cache
SETTLE = 1.5            # seconds without a write before a saved file counts as whole
HOME = Path(os.environ.get("HIVE_HOME") or Path.home())
TOUCHES = HOME / ".hive" / "touches.jsonl"   # core/overlap.py's list of which agent edited which file, when and in which chat
_L = threading.Lock()
_HIST, _BLOB, _RLOCK, _WHO = {}, {}, {}, {"at": 0, "ino": None, "by": {}}


class Gone(KeyError): pass


ALLOWED = lambda parts: True   # which names under the home folder may be shown: dash.py puts its own rule here (kb_parts_ok)


def _may(p):
    """Whether a real folder is one under the home folder that may be shown."""
    home = HOME.resolve(); return p.is_relative_to(home) and ALLOWED(p.relative_to(home).parts)


def small(p, most=1 << 16):
    """The text of one of git's own small files. OSError when it is no plain file (a pipe would hang whoever reads it) or bigger, ValueError when it is no text."""
    if not stat.S_ISREG(os.stat(p).st_mode): raise OSError("not a small file")   # opening a device can already do something
    with open(os.open(p, os.O_RDONLY | os.O_NONBLOCK | os.O_CLOEXEC), "rb") as s:
        st = os.fstat(s.fileno())
        if not stat.S_ISREG(st.st_mode) or st.st_size > most: raise OSError("not a small file")
        return s.read(most).decode()


def own_dir(d):
    """The folder git keeps for one working copy: its .git, or the one its .git file names. OSError or ValueError when there is none."""
    g = Path(d) / ".git"
    return g if g.is_dir() else Path(d) / small(g).split("gitdir:", 1)[1].strip()


def _held(common, top):
    """Whether the repo in this git folder may be read for the copy at top (both real): it is the copy's own, or in a folder that may be shown.
    A .git can be a link or name any folder, and must not open a repo the page itself may not."""
    i = common.parts.index(".git") if ".git" in common.parts else None
    at = Path(*common.parts[:i]) if i else common
    return at == top or _may(at)


def git_dir(d):
    """The git folder that a working copy's objects are in, or None when the folder is no copy of a repo that may be read."""
    try:
        top = Path(d).resolve(); g = own_dir(d).resolve()
        try: g = (g / small(g / "commondir").strip()).resolve()
        except FileNotFoundError: pass
        return g if (g / "HEAD").is_file() and _held(g, top) else None
    except (OSError, ValueError, IndexError, RuntimeError): return None   # RuntimeError: links in a ring


def _held_up(d):
    """Whether something in the way would hold git up in folder D: a pipe where it keeps its own files or reads what to ignore. An agent can put one there."""
    top = next((p for p in (d, *d.parents) if os.path.lexists(p / ".git")), None)
    if not top: return False
    def pipe(e):
        try: m = os.stat(e).st_mode
        except (OSError, ValueError): return False
        return (stat.S_ISFIFO(m) or stat.S_ISCHR(m)) and os.path.realpath(e) != os.devnull   # /dev/null is empty: it holds nothing up
    if any(pipe(p / n) for p in (d, *d.parents) if p.is_relative_to(top) for n in (".git", ".gitignore", ".gitattributes")): return True
    try: g = own_dir(top)
    except (OSError, ValueError, IndexError): return False   # git says what is wrong with it
    at = [g]
    try: at.append(g / small(g / "commondir").strip())
    except (OSError, ValueError): pass
    left = 4000   # names looked at: a repo has few loose ones here, and past that the time limit has to do
    for base in at:
        todo = [(base, 0), (base / "info", 1), (base / "objects/info", 1), (base / "objects/pack", 1), (base / "refs", 2)]
        while todo and left > 0:
            f, deep = todo.pop(0)   # git's few own files first, so a heap of refs can't use the names up
            try: es = list(os.scandir(f))
            except OSError: continue
            for e in es:
                left -= 1
                if e.is_dir(follow_symlinks=deep == 2):   # refs can be a link to a folder
                    if deep == 2: todo.append((Path(e.path), 2))
                elif not e.is_file(follow_symlinks=False) and pipe(e.path): return True
    return False


GIT_MAX = 64 << 20   # bytes of one answer kept in memory
AGAIN = 60           # seconds a folder where git ran out of time is left alone: the next page would wait as long
SLOW = 10            # seconds one git may take in a repo before others there are turned away: they would wait on the same thing
_STUCK, _CLEAR, _RUN = {}, {}, {}
SLOW_SAID = "git is taking too long in this repo: try again in a minute"


class Busy(OSError):
    """git can't answer in this repo now. No RuntimeError, which is git's own no: a page must not read this as a repo with no history."""


def _git(repo, *args, data=None, timeout=25, out=None, walk=False):
    """git's answer (bytes), or in the open file OUT. Where the sandbox is on, git runs in its box: a repo can name another one anywhere on the disk as
    the place of its objects or refs, or a file to include. WALK: a read of the whole repo for the Designs list, slow in a big one on a busy machine. It is
    counted apart, so that it turns away only other walks, never the page of someone with a design open."""
    d = Path(os.path.abspath(repo)); k = str(next((p for p in (d, *d.parents) if os.path.lexists(p / ".git")), d)); now = time.monotonic(); mine = (k, "walk") if walk else k
    if any(now - _STUCK.get(q, -AGAIN) < AGAIN or any(now - t > SLOW for t in list(_RUN.get(q, ()))) for q in {k, mine}): raise Busy(SLOW_SAID)
    if now - _CLEAR.get((k, str(d)), -10) > 5:
        if _held_up(d): raise Busy("something in this repo that isn't a file would hold git up, so its history isn't read")
        if len(_CLEAR) > 5000: _CLEAR.clear()
        _CLEAR[k, str(d)] = now
    env = {**os.environ, "GIT_OPTIONAL_LOCKS": "0", "GIT_TERMINAL_PROMPT": "0", "GIT_NO_LAZY_FETCH": "1", "GIT_NO_REPLACE_OBJECTS": "1", "GIT_LITERAL_PATHSPECS": "0", "LC_ALL": "C.UTF-8"}
    for n in ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_EXTERNAL_DIFF", "GIT_CEILING_DIRECTORIES"): env.pop(n, None)
    if not shutil.which("git"): raise RuntimeError("git isn't installed here")
    own = k in (str(HOME), str(HOME.resolve())) and (HOME / ".git").is_dir() and not (HOME / ".git").is_symlink()   # the home folder's own repo: no agent can write in its .git, and the box doesn't show it
    cmd = ["git", "--no-pager", "-C", str(d), *(["--git-dir", k + "/.git", "--work-tree", k] if own else []), "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "core.quotePath=false", "-c", "log.showSignature=false", *args]
    box = cmd if own else S.boxed(cmd, None, {n: v for n, v in env.items() if n.startswith("GIT_") or n == "LC_ALL"})
    if box is not cmd: box = ["/bin/sh", "-c", f'ulimit -f {2 * MAX_ALL // 512}; ulimit -c 0; exec "$@"', "sh", *box]   # it can't fill the disk either
    with tempfile.TemporaryFile() as got, tempfile.TemporaryFile() as err:   # files, not pipes: nothing git starts can fill the page's memory or keep it waiting
        with _L: _RUN.setdefault(mine, []).append(now)
        try: p = subprocess.run(box, cwd=str(d), stdout=out or got, stderr=err, timeout=timeout, env=env, **({"stdin": subprocess.DEVNULL} if data is None else {"input": data}))
        except subprocess.TimeoutExpired:
            if len(_STUCK) > 500: _STUCK.clear()
            _STUCK[mine] = time.monotonic(); raise Busy(SLOW_SAID) from None
        finally:
            with _L:
                _RUN[mine].remove(now)
                if not _RUN[mine]: del _RUN[mine]
        err.seek(0); got.seek(0)
        if p.returncode: raise RuntimeError("git: " + err.read(1 << 16).decode("utf-8", "replace").strip()[-200:])
        if os.fstat(got.fileno()).st_size > GIT_MAX: raise RuntimeError("git's answer here is too long to read")
        return got.read()


_REPO = {}
def repo_of(f):
    """(the repo's top folder, the design folder's path inside it), or (None, "") when no repo holds it or the one around it ignores it. Kept a minute."""
    f = Path(f).resolve(); d = f.parent
    with _L:
        c = _REPO.get(f)
        if c and time.monotonic() - c[0] < 60: return c[1]
    r = None, ""
    try:
        top, common = _git(d, "rev-parse", "--show-toplevel", "--git-common-dir").decode("utf-8", "surrogateescape").removesuffix("\n").rsplit("\n", 1); top = Path(top).resolve()
        if d.is_relative_to(top) and _held((d / common).resolve(), top):   # a repo's settings can name any folder as its top
            try: ignored = bool(_git(d, "check-ignore", "--", f.name))
            except RuntimeError: ignored = False   # 1: it isn't
            if not ignored: r = top, "" if d == top else d.relative_to(top).as_posix()
    except (Busy, S.NoBox): raise   # said on the page, not taken for a folder without a repo
    except (RuntimeError, OSError, ValueError, subprocess.SubprocessError): pass
    with _L:
        if len(_REPO) > 2000: _REPO.clear()
        _REPO[f] = (time.monotonic(), r)
    return r


def limit(name): return MAX_FILE if name.endswith(KICAD) else MAX_ALL


def files_of(f):
    """The design's files as they are on disk now: {path from its folder: the file}. Like in git, one behind a link isn't there."""
    f = Path(f).resolve(); out = {}
    for n in sorted({*S.sheets_of(f), *(f.stem + e for e in KICAD)}) if f.name.endswith(KICAD) else [f.name]:
        x = Path(os.path.normpath(f.parent / n))
        try:
            if x.resolve() == x and x.is_file() and x.stat().st_size <= limit(x.name) and S.may(x): out[n] = x
        except (OSError, RuntimeError): pass
    return dict(list(out.items())[:MAX_FILES])


def _blob_id(x):
    """The id git would give this file's bytes, kept by size and time so an unchanged board is read once. A file bigger than anything here opens
    goes by its size and time alone: a simulation that is still writing one would have it read whole again and again."""
    with S.src(x) as s:
        st = os.fstat(s.fileno()); k = (str(x), st.st_size, st.st_mtime_ns, st.st_ctime_ns)   # ctime: a file can be given any mtime, and designlist.py keeps these over a restart
        if st.st_size > MAX_ALL: return hashlib.sha1(f"{st.st_size} {st.st_mtime_ns}".encode()).hexdigest()
        with _L:
            if k in _BLOB: return _BLOB[k]
        h = hashlib.sha1(b"blob %d\0" % st.st_size)
        for b in iter(lambda: s.read(1 << 20), b""): h.update(b)
    with _L:
        if len(_BLOB) > 20000: _BLOB.clear()   # one project can have a thousand, and all of them are listed in turn
        _BLOB[k] = h.hexdigest()
    return h.hexdigest()


def _ls(repo, rev, paths):
    """{path: (blob id, size)} of these files in one commit, or of a folder's own files when the path ends in /. Paths are from the repo's top, "" for all it
    has there. Links and submodules are left out."""
    out = {}
    for e in _git(repo, "ls-tree", "-l", "-z", "--full-tree", rev, *(["--", *paths] if "" not in paths else [])).split(b"\0"):
        meta, _, name = e.partition(b"\t"); a = meta.split()
        if len(a) == 4 and a[1] == b"blob" and a[0] != b"120000" and a[3].isdigit(): out[name.decode("utf-8", "surrogateescape")] = a[2].decode(), int(a[3])
    return out


_SHEETS = {}
def sheets_in(repo, blobs):
    """{blob id: the sheet files that schematic names}, read from git's objects together and kept: a content never changes."""
    with _L: out = {b: _SHEETS[b] for b in blobs if b in _SHEETS}
    todo = sorted(set(blobs) - out.keys())
    if not todo: return out
    CACHE.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryFile(dir=CACHE) as raw:
        _git(repo, "cat-file", "--batch", data="".join(b + "\n" for b in todo).encode(), timeout=60, out=raw); raw.seek(0)
        for b in todo:
            head = raw.readline().split()
            if len(head) == 3: out[b] = S.sheets_in(raw.read(int(head[2])).decode("utf-8", "replace")); raw.read(1)
    with _L:
        if len(_SHEETS) > 20000: _SHEETS.clear()
        _SHEETS.update(out)
    return out


def _path(folder, name):
    """A path from the design's folder as one from the repo's top, or None when it leads out of the repo."""
    q = os.path.normpath(os.path.join(folder, name)); return None if q.startswith(("/", "../")) or q == ".." else q


def _tree(repo, rev, folder, f):
    """{path from the design's folder: (blob id, size)} of the files the design has in one commit, and of the tables that name its libraries."""
    pre = folder + "/" if folder else ""; got = {p[len(pre):]: v for p, v in _ls(repo, rev, [pre] if f.name.endswith(KICAD) else [pre + f.name]).items()}
    if not f.name.endswith(KICAD): return got
    here = [n for n in got if n.endswith(KICAD)]
    def read(ps):
        away = {q: p for p in ps if p not in got and (q := _path(folder, p))}
        if away: got.update((away[q], v) for q, v in _ls(repo, rev, sorted(away)).items() if q in away)
        ids = {p: got[p][0] for p in ps if p in got and got[p][1] <= MAX_FILE}; names = sheets_in(repo, ids.values())
        return {p: names[b] for p, b in ids.items() if b in names}
    return {n: got[n] for n in sorted({*S.sheets(f.stem, here, read), *(f.stem + e for e in KICAD), *TABLES}) if n in got}


REFS = ("origin/main", "origin/master")
def follows(common):
    """The merged branch of a repo whose own main branch follows another remote than origin, like "backup/main", else None. Its merges come in there, and its
    origin can stand still for days. Read from git's settings as text."""
    try: lines = small(Path(common) / "config", 1 << 20).splitlines()
    except (OSError, ValueError): return None
    at, got = None, {}
    for l in lines:
        if l.lstrip().startswith("["): m = re.match(r'\s*\[branch "(main|master)"\]\s*$', l); at = m and m[1]
        elif at and (m := re.match(r"\s*(remote|merge)\s*=\s*(\S+)\s*$", l)): got[at, m[1]] = m[2]
    for b in ("main", "master"):
        r, to = got.get((b, "remote"), ""), got.get((b, "merge"))
        if r != "origin" and re.fullmatch(r"\w[\w-]*", r) and to == "refs/heads/" + b: return f"{r}/{b}"
    return None


def _at(f, ref=""):
    """(repo, the design's folder in it, the commit its versions are read back from). ref: the merged branch as last fetched, one of REFS or the one the repo follows;
    the file needn't be in the folder then. (None, "", None) when there is no commit to read."""
    if ref:
        if not re.fullmatch(r"\w[\w-]*/(main|master)", ref): raise ValueError("no such branch")
        f = Path(f); repo = next((d for d in f.parents if (d / ".git").exists()), None)
        if not repo or not repo.is_relative_to(HOME) or repo.resolve() != HOME.resolve() / repo.relative_to(HOME) or not git_dir(repo): return None, "", None   # reached through a link: not the repo that was asked for
        if ref not in REFS and ref != follows(git_dir(repo)): raise ValueError("no such branch")
        folder = f.parent.relative_to(repo).as_posix(); folder = "" if folder == "." else folder
    else: repo, folder = repo_of(f)
    if not repo: return None, "", None
    try: return repo, folder, _git(repo, "rev-parse", "--verify", "--end-of-options", "refs/remotes/" + ref if ref else "HEAD").decode().split()[0]
    except (RuntimeError, IndexError): return repo, folder, None   # a repo with no commit yet


def _what(names, stem):
    """What a revision touched, in the viewer's own words: board, schematic, rules."""
    w = []
    if stem + ".kicad_pcb" in names: w.append("board")
    if any(n.endswith(".kicad_sch") for n in names): w.append("schematic")
    if any(n.endswith((".kicad_dru", ".kicad_pro")) for n in names): w.append("rules")
    return w


BESIDE = lambda f, repo, was=None: None   # designlist.py: the other folder in the repo that holds this board too (latest/ beside kicad/). was: says of a file that is in no folder now whether it counts


def commits(f, ref=""):
    """The commits that touched the design, newest first: {rev, id, t, title, body, files, what, n}. Read again only when the repo's HEAD (or ref) moves.
    A board kept in two folders (BESIDE) has one list: a commit that is only in the other one names that folder as `in`. It starts with the
    newest commit of f's own folder, and the numbers count from the first in either, so a revision has the same number whichever file is open."""
    f = Path(f); repo, folder, head = _at(f, ref)
    if not head: return []
    two = BESIDE(f, repo) if f.name.endswith(KICAD) else None; cs = _walk(f, repo, folder, two, head, ref)
    if two is None: return cs
    i = next((i for i, c in enumerate(cs) if "in" not in c), None)
    return cs[i:] if i is not None else _walk(f, repo, folder, None, head, ref) or cs   # none of its own among the newest MAX_REVS; or none at all, when latest/ has its first board and no commit yet


def _where(repo, head, folder, f):
    """Where a design's commits are looked for: (git's pathspecs, the folders its files are in, the files it has elsewhere). In its own folder and in the ones below
    that hold its sheets, a sheet that is gone counts too, and one that only another design uses doesn't."""
    esc = lambda s: re.sub(r"([\\*?\[\]])", r"\\\1", s); at = lambda d, n: f"{d}/{n}" if d else n; glob = lambda p: ":(top,glob)" + p
    if not f.name.endswith(KICAD): return [glob(esc(at(folder, f.name)))], {folder}, set()
    mine = {_path(folder, n) for n in _tree_kept(repo, head, folder, f) if n.endswith(".kicad_sch")}; pre = folder + "/" if folder else ""
    dirs = {folder, *(p.rpartition("/")[0] for p in mine if p.startswith(pre))}; far = {p for p in mine if p.rpartition("/")[0] not in dirs}
    no = [p for p in _ls(repo, head, sorted(d + "/" if d else "" for d in dirs)) if p.endswith(".kicad_sch") and p.rpartition("/")[0] in dirs and p not in mine]
    return [*(glob(esc(at(folder, f.stem + e))) for e in KICAD), *(glob(esc(at(d, "")) + "*.kicad_sch") for d in sorted(dirs)), *(":(top,literal)" + p for p in sorted(far)),
            *(":(top,exclude,literal)" + p for p in sorted(no))], dirs, far


def _walk(f, repo, folder, two, head, ref):
    """commits() of the folder and, unless it is None, of the folder two with it."""
    stem = f.stem; k = (str(repo), folder, two, f.name if not f.name.endswith(KICAD) else stem + ".", ref); ds = (folder,) if two is None else (folder, two)
    with _L:
        c = _HIST.get(k)
        if c and c[0] == head: return c[1]
    parts = {d: _where(repo, head, d, f) for d in ds}; spec = [x for d in ds for x in parts[d][0]]
    if c and c[2] != spec: c = None   # other sheets than before: their history belongs to it as well
    since = [head]   # a repo that moved on is read from where it was: a big one is walked once
    if c:
        try: _git(repo, "merge-base", "--is-ancestor", c[0], head); since = [head, "^" + c[0]]
        except RuntimeError: c = None   # history was rewritten
        if c and _git(repo, "rev-list", "-n", "1", "--min-parents=2", *since).strip(): c, since = None, [head]   # a merge puts commits among the ones before it
    cut = os.urandom(8).hex(); by = "\x02" + cut   # no commit's own words can hold it, whatever they are; -c: with the files a merge changed itself
    raw = _git(repo, "log", "-n", str(MAX_REVS + 1), "-c", "--no-show-signature", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-only", "-z", f"--format=%x01{cut}" + f"%x02{cut}".join(("%H", "%h", "%ct", "%s", "%b")) + f"%x03{cut}", *since, "--", *spec)
    out = []
    for part in raw.decode("utf-8", "replace").split("\x01" + cut)[1:]:
        info, _, names = part.partition("\x03" + cut); a = info.split(by, 4)
        if len(a) < 5 or not a[2].isdigit(): continue
        by_ = {}
        for n in filter(None, (n.strip("\n") for n in names.split("\0"))):
            for d in ds:
                if n in parts[d][2] or n.rpartition("/")[0] in parts[d][1]: by_.setdefault(d, set()).add(os.path.relpath("/" + n, "/" + d)); break
        at = folder if folder in by_ or two not in by_ else two; ns = sorted(by_.get(at, ()))
        out.append({"rev": a[1], "id": a[0], "t": int(a[2]), "title": "" if a[3].strip() in AUTO else a[3].strip()[:300], "body": a[4].strip()[:2000], "files": ns, "what": _what(ns, stem), **({"in": two} if at != folder else {})})
    if c: out += [dict(r) for r in c[1]]
    more = len(out) > MAX_REVS or bool(c and c[1] and c[1][0]["n"] is None); out = out[:MAX_REVS]
    for i, r in enumerate(out): r["n"] = None if more else len(out) - i   # a number only when the whole history is here to count
    with _L:
        if len(_HIST) > 300: _HIST.clear()
        _HIST[k] = (head, out, spec)
    return out


_PUT = {}
def made(f, blob, ref=""):
    """The newest of commits() that put this content (git's id for it) in the design's file f, or None."""
    f = Path(f); repo, folder, head = _at(f, ref)
    if not head: return None
    k = (str(repo), folder, f.name, head)
    with _L: ids = _PUT.get(k)
    if ids is None:
        ids = {}; raw = _git(repo, "log", "-n", str(MAX_REVS + 1), "-c", "--no-show-signature", "--no-ext-diff", "--no-textconv", "--no-renames", "--raw", "--no-abbrev", "--format=%x01%H", head, "--", f":(top,literal){folder + '/' if folder else ''}{f.name}")
        for part in raw.split(b"\x01")[1:]:
            for b in re.findall(rb"^:+(?:\d+ )+(?:[0-9a-f]{40,64} )+?([0-9a-f]{40,64}) [AMT]+\t", part, re.M): ids.setdefault(b.decode(), part.split(None, 1)[0].decode())   # a merge has an id for each side before the one it made
        with _L:
            if len(_PUT) > 300: _PUT.clear()
            _PUT[k] = ids
    return next((c for c in commits(f, ref) if c["id"] == ids.get(blob)), None)


def content(f, ref=""):
    """git's id for what the design's file f holds in its newest version, or None when that has no such file."""
    if not ref:
        try: return _blob_id(Path(f))
        except OSError: return None
    f = Path(f); repo, folder, tip = _at(f, ref); return (_tree_kept(repo, tip, folder, f).get(f.name) or (None,))[0] if tip else None


def _is(c, rev): return c["rev"] == rev or len(rev) >= 7 and c["id"].startswith(rev)   # an id cut at another length names the same commit


def _touched(folder):
    """The edits agents made under a folder (a path from home), oldest first: [(t, agent, thread, path)]. Only what was added is read."""
    with _L:
        try:
            st = TOUCHES.stat()
            if st.st_ino != _WHO["ino"] or st.st_size < _WHO["at"]: _WHO.update(at=0, ino=st.st_ino, by={})
            if st.st_size > _WHO["at"]:
                with TOUCHES.open("rb") as s: s.seek(_WHO["at"]); b = s.read(64 << 20)
                b = b[:b.rfind(b"\n") + 1]; _WHO["at"] += len(b)
                for line in b.splitlines():
                    try: d = json.loads(line); t, a, p = float(d["t"]), str(d["agent"]), str(d["path"])
                    except (ValueError, KeyError, TypeError): continue
                    if p.startswith("projects/"): _WHO["by"].setdefault("/".join(p.split("/")[:2]), []).append((t, a, str(d.get("thread") or ""), p))
        except OSError: return []
        return [x for x in _WHO["by"].get("/".join(folder.split("/")[:2]), ()) if x[3].startswith(folder + "/")]


def _who(f, after, until):
    """The agent whose work a version is, and its chat: the last to edit the design's folder in that time, else the only one who
    edited the folder around it (a script wrote the board). None when that doesn't say."""
    d = Path(f).parent
    if not d.is_relative_to(HOME): return None
    rel = d.relative_to(HOME).as_posix(); up = rel.rsplit("/", 1)[0]
    lo = max(after or 0, until - 12 * 3600)
    near = [x for x in _touched(up if up.count("/") >= 2 else rel) if lo < x[0] <= until + 5]
    here = [x for x in near if x[3].startswith(rel + "/")]
    if not here and len({x[1] for x in near}) != 1: return None
    x = (here or near)[-1]; return {"who": x[1], "chat": x[2]}


def _who_in(paths, t):
    """_who for a version that no one copy holds (a merged one): the last agent to edit the design's folder in any copy before it was made."""
    near = [x for p in paths for x in _touched(p.rsplit("/", 1)[0]) if t - 12 * 3600 < x[0] <= t + 5]
    if not near: return None
    x = max(near); return {"who": x[1], "chat": x[2]}


def _merged(f, ref):
    """state() of the merged design: its last commit there, never a draft."""
    repo, folder, tip = _at(f, ref); tree = {n: v[0] for n, v in (_tree_kept(repo, tip, folder, f) if tip else {}).items() if n not in TABLES}
    if f.name not in tree: raise Gone(f.name)
    cs = commits(f, ref); last = cs[0] if cs else {"rev": tip[:9], "n": None, "title": "", "t": 0, "what": []}
    r = {"sig": hashlib.sha256("\n".join(f"{n}\t{b}" for n, b in sorted(tree.items())).encode("utf-8", "surrogateescape")).hexdigest()[:16], "t": last["t"], "settled": True, "draft": False, "changed": [],
         "what": last["what"], "total": len(cs), "rev": last["rev"], "n": last["n"], "title": last["title"], "saved": last["t"], "ref": ref}
    return {**r, **(_who_merged(f, repo, folder, last["t"]) or {})}


def _who_merged(f, repo, folder, t):
    """Who made a merged version: the copies aren't known here, so designlist.py says which folders to look in (COPIES)."""
    rel = "/".join(x for x in (folder, f.name) if x)
    return _who_in([f"projects/{n}/{rel}" for n in COPIES(repo)], t)
COPIES = lambda repo: [repo.relative_to(HOME / "projects").as_posix()] if repo.is_relative_to(HOME / "projects") else []


def _marks_sig(f):
    """A 3D file's PART.marks.json (cad.py marks3d) is no file of the design, but when a check writes it again the page has new pins to show."""
    if f.name.endswith(KICAD): return b""
    try: s = f.with_name(f.stem + ".marks.json").stat(); return f"\nmarks\t{s.st_size}\t{s.st_mtime_ns}".encode()
    except OSError: return b""


def state(f, ref=""):
    """The newest revision, cheap enough to ask every few seconds: {sig, t, settled, draft, changed, what, rev, n, title, saved, total}.
    sig changes when any of the design's files does. draft: some differ from the last commit; changed names them."""
    if ref: return _merged(Path(f), ref)
    f = Path(f).resolve(); fs = files_of(f); now = time.time()
    if f.name not in fs:
        if f.is_file() and f.stat().st_size > limit(f.name): raise ValueError(f"{f.name} is over {limit(f.name) >> 20} MB, more than this page opens")
        raise Gone(f.name)
    st = {n: x.stat() for n, x in fs.items()}; t = max(s.st_mtime for s in st.values())
    sig = hashlib.sha256("\n".join(f"{n}\t{s.st_size}\t{s.st_mtime_ns}" for n, s in st.items()).encode() + _marks_sig(f)).hexdigest()[:16]
    cs = commits(f); last = cs[0] if cs else None; r = {"sig": sig, "t": t, "settled": now - t > SETTLE or t > now + 60, "draft": False, "changed": [], "what": [], "total": len(cs)}
    if last:
        repo, folder = repo_of(f); was = {n: v[0] for n, v in _tree_kept(repo, last["id"], folder, f).items() if n not in TABLES}
        here = {n: _blob_id(x) for n, x in fs.items() if n in was or "/" not in n or repo_of(x)[0] == repo}   # a sheet from outside this repo has no revisions in it
        r["changed"] = sorted(n for n in set(was) | set(here) if was.get(n) != here.get(n))
        r["draft"] = bool(r["changed"])
        r.update(rev=last["rev"], n=last["n"], title=last["title"], saved=last["t"])
    else: r.update(draft=True, changed=sorted(fs), rev=None, n=None, title="", saved=None)
    r["what"] = _what(r["changed"], f.stem) if r["draft"] else last["what"]
    if (g := f.with_name(f.stem + ".guide.json")).is_file() and g.resolve().is_relative_to(HOME.resolve()): r["guide"] = g.resolve().relative_to(HOME.resolve()).as_posix()   # its assembly steps (guide.js)
    r.update((_who(f, last["t"] if last else None, t) if r["draft"] else _who(f, cs[1]["t"] if len(cs) > 1 else None, last["t"])) or {})
    return r


_TREES = {}
def _tree_kept(repo, rev, folder, f):
    """_tree for one full commit id: it never changes, so it is kept."""
    k = (str(repo), rev, folder, f.stem + "." if f.name.endswith(KICAD) else f.name)
    with _L:
        if k in _TREES: return _TREES[k]
    v = _tree(repo, rev, folder, f)
    with _L:
        if len(_TREES) > 500: _TREES.clear()
        _TREES[k] = v
    return v


def history(f, ref=""):
    """Every revision for the list, newest first; the draft, when there is one, comes first with rev "draft"."""
    s = state(f, ref); f = Path(f) if ref else Path(f).resolve(); rs = commits(f, ref)
    repo, folder, _ = _at(f, ref); there = lambda r: repo / r["in"] / f.name if "in" in r else f
    if ref: who = lambda i, r: _who_merged(f, repo, r.get("in", folder), r["t"])
    else: who = lambda i, r: _who(there(r), rs[i + 1]["t"] if i + 1 < len(rs) else None, r["t"])
    cs = [{**{k: v for k, v in r.items() if k not in ("id", "in")}, **(who(i, r) or {})} for i, r in enumerate(rs)]
    d = [{"rev": "draft", "t": s["t"], "title": "", "body": "", "files": s["changed"], "what": s["what"], "n": None, **{k: s[k] for k in ("who", "chat") if k in s}}] if s["draft"] else []
    return {"now": s, "revs": d + cs, "more": bool(cs) and cs[0]["n"] is None}


MODELS = 64 << 20       # the 3D models of one past board, together
def _models(repo, commit, folder, board):
    """{path in the repo: (blob id, size)} of the 3D models a board names by a path from its own folder, as that commit has them."""
    want = set()
    for p in set(re.findall(r'\(model\s+"?\$[{(]KIPRJMOD[)}]/([^"\s)]+)', board)):
        q = os.path.normpath((folder + "/" if folder else "") + p)
        if q.startswith("..") or not re.search(r"\.(step|stp|wrl|wrz|iges|igs)$", q, re.I): continue
        base = q.rsplit(".", 1)[0]; want |= {q, *(base + e for e in (".step", ".stp", ".STEP", ".wrl"))}   # KiCad takes a STEP beside a WRL when there is one
    if not want: return {}
    out, room = {}, MODELS
    for d in sorted({q.rpartition("/")[0] for q in want}):   # by folder: a board can name hundreds of files
        for p, v in _ls(repo, commit, [d + "/" if d else ""]).items():
            if p in want and room > v[1]: out[p] = v; room -= v[1]
    return out


def at(f, rev, ref="", models=False):
    """The design's main file as it was at a revision from commits(), or with no rev as it is merged at ref: written from git's objects into the
    cache, once per content. models: with the 3D models it names from its own repo."""
    f = Path(f) if ref else Path(f).resolve(); repo, folder, tip = _at(f, ref)
    r = next((r for r in commits(f, ref) if _is(r, rev)), None) if rev else {"id": tip} if ref else None
    if not r or not r["id"]: raise Gone("no such revision")
    c = r["id"]; tree = _tree_kept(repo, c, folder, f)
    if "in" in r and f.name in (other := _tree_kept(repo, c, r["in"], f)): folder, tree = r["in"], other   # a sheet that is only in its own folder is read there, as it was then
    if f.name not in tree: raise Gone(f"{f.name} wasn't there yet in that revision")
    want = {n: v for n, v in tree.items() if v[1] <= limit(n)}
    if f.name not in want or len(want) > MAX_FILES or sum(v[1] for v in want.values()) > MAX_ALL: raise ValueError("that revision is too big to show")
    key = lambda *a: hashlib.sha256("\n".join([*a, *(f"{n}\t{v[0]}" for n, v in sorted(want.items()))]).encode("utf-8", "surrogateescape")).hexdigest()[:24]
    pre = folder + "/" if folder else ""; laid = {_path(folder, n): v for n, v in want.items()}; k = key()   # as in the repo, so what is in ../lib or ../common is where the design looks
    far = any(n.startswith("../") for n in want); main = _write(repo, key(folder), laid, pre + f.name) if far else _write(repo, k, want, f.name)
    if not models or f.suffix != ".kicad_pcb": return main
    more = _models(repo, c, folder, main.read_text(errors="replace"))
    if not more: return main
    want = {**laid, **more}; return _write(repo, key(k), want, pre + f.name)


def _write(repo, key, want, main):
    """Files from git's objects ({name: (blob id, size)}) in the cache folder rev-KEY; returns main's path there."""
    d = CACHE / ("rev-" + key)
    with _L: lk = _RLOCK.setdefault(key, threading.Lock())
    with lk:
        if d.is_dir() and (d / main).is_file(): os.utime(d); return d / main
        tmp = CACHE / f"rev-{key}.{os.getpid()}.tmp"; shutil.rmtree(tmp, ignore_errors=True); tmp.mkdir(parents=True)
        names = sorted(want)
        with tempfile.TemporaryFile(dir=CACHE) as raw:   # through a file: a board with its models can be tens of MB
            _git(repo, "cat-file", "--batch", data="".join(want[n][0] + "\n" for n in names).encode(), timeout=60, out=raw); raw.seek(0)
            for n in names:
                head = raw.readline().split()
                if len(head) != 3 or head[1] != b"blob": raise RuntimeError("git has lost part of that revision")
                p = tmp / n; p.parent.mkdir(parents=True, exist_ok=True); left = int(head[2])
                with p.open("wb") as o:
                    while left:
                        b = raw.read(min(left, 1 << 20))
                        if not b: raise RuntimeError("git has lost part of that revision")
                        o.write(b); left -= len(b)
                raw.read(1)
        shutil.rmtree(d, ignore_errors=True); tmp.rename(d)
    _trim(d)
    return d / main


def _trim(new):
    """Only the KEEP revisions used last stay written out. A drawing under way holds its files open or has read them already."""
    ds = []
    for p in CACHE.glob("rev-*"):
        try:
            if re.fullmatch(r"rev-[0-9a-f]{24}", p.name) and p != new: ds.append((p.stat().st_mtime, p))
        except OSError: pass
    for t, p in sorted(ds, reverse=True)[KEEP - 1:]:
        if time.time() - t > 900: shutil.rmtree(p, ignore_errors=True)


# ---------- comments: which revision each was made on ----------

def _lost(f, rev, ref):
    """The mark of a commit that was taken out of the history while a page still showed it: git has it for some weeks more. It has no number any more.
    A board kept in two folders (BESIDE) may be in the other one alone there, and that folder may have gone with the commit."""
    repo, folder, _ = _at(f, ref)
    if not repo or not re.fullmatch("[0-9a-f]{7,40}", rev): raise Gone("no such revision")
    try:
        full, short, t = _git(repo, "log", "-1", "--format=%H %h %ct", "--end-of-options", rev + "^{commit}").decode().split()
        held = lambda d: set(_tree_kept(repo, full, d, f)) - set(TABLES); was = lambda p: p.is_relative_to(repo) and p.name in held(p.parent.relative_to(repo).as_posix())
        if full.startswith(rev) and (held(folder) or f.name.endswith(KICAD) and (two := BESIDE(f, repo, was)) is not None and held(two)): return {"rev": short, "n": None, "t": int(t)}
    except (RuntimeError, ValueError): pass
    raise Gone("no such revision")


def mark(f, rev="", ref=""):
    """The revision a comment or an answer is about, kept with it: {rev, n, t} for a commit, {rev, n: None, t, draft} for files saved since rev."""
    if rev:
        c = next((r for r in commits(f, ref) if _is(r, rev)), None)
        if not c: return _lost(Path(f), rev, ref)
        return {"rev": c["rev"], "n": c["n"], "t": c["t"]}
    s = state(f, ref)
    return {"rev": s["rev"], "n": None, "t": int(s["t"]), "draft": True} if s["draft"] else {"rev": s["rev"], "n": s["n"], "t": s["saved"]}


def mark_late(f, cad, at, t, rev="", ref="", tries=20, wait=15):
    """The mark of a comment made while git was too slow to say (Busy): asked again for five minutes and put on it then. at: {doc, id} and, for a reply, its
    number; t: when it was written. Files saved since then are not what it was about, so it stays without one."""
    for _ in range(tries):
        time.sleep(wait)
        try: m = mark(f, rev, ref)
        except Busy: continue
        except Exception: return None
        if not rev and (m["t"] or 0) > t: return None
        try: cad.notes_do({**at, "do": "on", "on": m})
        except Exception: return None   # deleted meanwhile
        return m


def named(f, notes, ref=""):
    """The notes with each "on" as it stands now: a draft that has been committed since goes by its revision's number."""
    cs = commits(f, ref); by = {c["rev"]: i for i, c in enumerate(cs)}
    def on(m):
        if not isinstance(m, dict): return m
        i = by.get(m.get("rev"))
        if not m.get("draft"): return m if i is None else {**m, "n": cs[i]["n"]}
        later = cs[:i] if i is not None else [] if m.get("rev") else cs   # newest first: those after the one the draft was made from
        c = next((c for c in reversed(later) if c["t"] >= (m.get("t") or 0)), None)
        return {"rev": c["rev"], "n": c["n"], "t": c["t"]} if c else m
    fix = lambda x: {**x, "on": on(x["on"])} if x.get("on") else x
    return [{**fix(n), **({"replies": [fix(r) for r in n["replies"]]} if n.get("replies") else {})} for n in notes]


def on_words(m):
    return "" if not m else "the unsaved draft" if m.get("draft") and not m.get("rev") else "the draft after " + m["rev"] if m.get("draft") else f"revision {m['n']}" if m.get("n") else "revision " + str(m.get("rev"))


def _design(a):
    """A design named on the command line: its board, or the schematic when it has none, or any other design's file. (file, the name its comments are kept under)"""
    f = Path(a).expanduser(); f = f if f.is_absolute() or f.exists() else HOME / a
    import cad, designlist
    globals().update(BESIDE=designlist.D.BESIDE, COPIES=designlist.D.COPIES)   # run by itself, this file is another module than the one designlist.py has
    if f.is_dir(): f = next(iter(sorted(f.glob("*.kicad_pcb")) + sorted(f.glob("*.kicad_sch"))), f)
    b = f.with_suffix(".kicad_pcb"); f = (b if f.name.endswith(KICAD) and b.is_file() else f).resolve()
    if not f.is_file() or not (designlist.is_design(f.name) or designlist.gerber.is_set(f)): sys.exit(f"no design at {a}: name a board, a schematic, a 3D model, a chip layout, a result or a set of Gerbers")
    if not f.is_relative_to(HOME.resolve()): sys.exit("that design is outside the home folder")
    return f, designlist.notes_doc(f.relative_to(HOME.resolve()).as_posix(), cad)


def _sent(f): return f.relative_to(HOME.resolve()).parts[0] == "files"   # sent in a post: it has no revisions


def runs(refs):
    """Refs in few words, in order: C1, C2, C3, C7 is "C1-C3, C7"."""
    out = []
    for r in sorted(refs, key=lambda r: [int(x) if i % 2 else x for i, x in enumerate(re.split(r"(\d+)", r))]):
        m = re.fullmatch(r"(.*?)([1-9]\d*)", r); name, n = (m[1], int(m[2])) if m else (r, None)
        if out and n and out[-1][0] == name and out[-1][2] == n - 1: out[-1][2] = n
        else: out.append([name, n, n])
    return ", ".join(x if a is None else f"{x}{a}" + ("" if a == b else f", {x}{b}" if b == a + 1 else f"-{x}{b}") for x, a, b in out)


def cli_comments(a, everything=False):
    import cad
    f, doc = _design(a); nd = cad.notes_do({"doc": doc}); ns = named(f, nd["notes"]); on = "sent in a post" if _sent(f) else "now " + on_words(mark(f))
    show = [n for n in ns if everything or (n.get("status") != "done" and n.get("sent"))]
    wait = sum(1 for n in ns if n.get("status") != "done" and not n.get("sent"))
    print(f"{f.name}, {on}: {len(show)} comment{'' if len(show) == 1 else 's'}" + (f" ({wait} more not sent yet: still being written, leave them)" if wait else ""))
    for n in show:
        at = "" if not n.get("at") or n["view"] == "3d" else f" at x = {n['at'][0]:g}" if n["view"] == "plot" else f" at ({', '.join(f'{v:g}' for v in n['at'])}) {'um' if n['view'] == 'chip' else 'mm'}"
        where = {"3d": "3D", "sch": "schematic", "page": "drawing", "chip": "layout"}.get(n["view"], n["view"]) + (f"{ {'plot': '', 'board': ' in'}.get(n['view'], ' sheet')} {n['sheet']}" if n.get("sheet") else "")
        print(f"\n#{n['id']} [{n['status']}] {n.get('target') or 'no part'}, {where}{at}" + (f", on {on_words(n['on'])}" if n.get("on") else "") + f": {n['text']}")
        for r in n.get("replies") or []: print(f"   {r['by'] or 'the person'}" + (f", fixed in {on_words(r.get('on'))}" if r.get("fixed") else "") + f": {r['text']}")
    if show: print(f"\nAnswer one, on standard input: python3 {Path(__file__).resolve()} answer {f.relative_to(HOME.resolve())} NUMBER [--fixed]")
    for kind, box in (("have", "Have it"), ("soldered", "Soldered")):
        by = {}
        for ref, part in nd["ticks"].get(kind, {}).items(): by.setdefault(part, []).append(ref)
        if by: print(f'\n"{box}" is ticked in the Parts tab for these, each as the part it was then:')
        for part, refs in by.items(): print(f"   {runs(refs)}: {', '.join(x for x in part.split('|') if x)}")


def _models_since(cad, f, t):
    """Whether a 3D model the board names from its own project was saved after t: a part drawn in the wrong place can be put right there, with the board's file as it was. By the time it was saved: a model written again the same counts too."""
    if not t or f.suffix != ".kicad_pcb": return False
    try: return any(p.stat().st_mtime > t for p in cad._own_models(f))
    except (OSError, ValueError): return False


def cli_answer(a, nid, words, fixed):
    import cad
    f, doc = _design(a); who = os.environ.get("HIVE_NAME") or "agent"
    n = next((n for n in cad.notes_do({"doc": doc})["notes"] if n["id"] == nid), None)
    if not n: sys.exit(f"no comment {nid} on {f.name}")
    if fixed and n.get("on") and (on := mark(f)) and (on["rev"], on.get("draft"), on["t"]) == (n["on"].get("rev"), n["on"].get("draft"), n["on"].get("t")) and not _models_since(cad, f, n.get("t")):
        sys.exit(f"the design hasn't changed since comment {nid} was made: save the fix first, or answer without --fixed")
    cad.notes_do({"doc": doc, "do": "reply", "id": nid, "text": words, "by": who, "fixed": fixed, "on": None if _sent(f) else mark(f)})
    print(f"answered comment {nid} on {f.name}" + ("" if not fixed else ", fixed" if _sent(f) else f", fixed in {on_words(mark(f))}"))


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    a = [x for x in sys.argv[1:] if not x.startswith("--")]; flags = {x for x in sys.argv[1:] if x.startswith("--")}
    if len(a) == 2 and a[0] == "comments" and flags <= {"--all"}: cli_comments(a[1], bool(flags))
    elif len(a) == 3 and a[0] == "answer" and a[2].lstrip("#").isdigit() and flags <= {"--fixed"}:
        w = sys.stdin.read().strip()
        if not w: sys.exit("write the answer on standard input")
        cli_answer(a[1], int(a[2].lstrip("#")), w, bool(flags))
    else: sys.exit(__doc__.split("For an agent", 1)[1].join(["For an agent", ""]))
