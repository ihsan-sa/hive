"""A design's revisions for the side panel's viewers (web/js/preview/cad.js): what is newest, what changed, and any past one.

A design is a KiCad board with its schematic sheets, project and rules, in one folder. Its revisions are the git commits that
touched those files, numbered from 1; files saved since the last commit are the newest revision too, marked as a draft.
A past revision is written from git's own objects into the drawing cache, and cad.py draws it like any other file. Nothing here
writes in the design's folder or its repo, and git runs no program the repo names: no filter, text converter, hook, monitor,
signature check or fetch. dash.py loads this on first use (designs_mod()) and serves /api/cad/state, /api/cad/history and rev=.

For an agent, the comments someone pinned on a design in the viewer (cad.py keeps them) and an answer to one:
    designs.py comments BOARD.kicad_pcb [--all]            the ones sent and still open (--all: finished ones too)
    designs.py answer BOARD.kicad_pcb 3 [--fixed] < words  an answer under comment 3. --fixed: it is fixed in the design as saved now
"""
import hashlib, json, os, re, shutil, subprocess, sys, threading, time
from pathlib import Path

CACHE = Path(os.environ.get("HIVE_CAD_CACHE") or Path.home() / ".cache" / "hive-cad")
KICAD = (".kicad_pcb", ".kicad_sch", ".kicad_pro", ".kicad_dru")
TABLES = ("fp-lib-table", "sym-lib-table")
AUTO = ("auto backup", "sync")   # what a timer's commit says: no words of anyone's, so none are shown
MAX_REVS = 400          # the newest ones listed
MAX_FILE = 64 << 20     # one file of a past revision
MAX_ALL = 256 << 20     # all of them together
MAX_FILES = 400
KEEP = 8                # past revisions kept written out; the drawings themselves stay in cad.py's cache
SETTLE = 1.5            # seconds without a write before a saved file counts as whole
HOME = Path(os.environ.get("HIVE_HOME") or Path.home())
TOUCHES = HOME / ".hive" / "touches.jsonl"   # core/overlap.py's list of which agent edited which file, when and in which chat
_L = threading.Lock()
_HIST, _BLOB, _RLOCK, _WHO = {}, {}, {}, {"at": 0, "ino": None, "by": {}}


class Gone(KeyError): pass


def _git(repo, *args, data=None, timeout=25):
    env = {**os.environ, "GIT_OPTIONAL_LOCKS": "0", "GIT_TERMINAL_PROMPT": "0", "GIT_NO_LAZY_FETCH": "1", "GIT_NO_REPLACE_OBJECTS": "1", "GIT_LITERAL_PATHSPECS": "0", "LC_ALL": "C.UTF-8"}
    for k in ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_EXTERNAL_DIFF", "GIT_CEILING_DIRECTORIES"): env.pop(k, None)
    p = subprocess.run(["git", "--no-pager", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "core.quotePath=false", "-c", "log.showSignature=false", *args],
                       cwd=str(repo), input=data, capture_output=True, timeout=timeout, env=env)
    if p.returncode: raise RuntimeError("git: " + p.stderr.decode("utf-8", "replace").strip()[-200:])
    return p.stdout


_REPO = {}
def repo_of(f):
    """(the repo's top folder, the design folder's path inside it), or (None, "") when no repo holds it or the one around it ignores it. Kept a minute."""
    f = Path(f).resolve(); d = f.parent
    with _L:
        c = _REPO.get(f)
        if c and time.time() - c[0] < 60: return c[1]
    r = None, ""
    try:
        top = Path(_git(d, "rev-parse", "--show-toplevel").decode("utf-8", "replace").rstrip("\n")).resolve()
        try: ignored = bool(_git(d, "check-ignore", "--", f.name))
        except RuntimeError: ignored = False   # 1: it isn't
        rel = d.relative_to(top).as_posix() if d.is_relative_to(top) else ""
        if not ignored: r = top, "" if rel == "." else rel
    except (RuntimeError, OSError, subprocess.SubprocessError): pass
    with _L:
        if len(_REPO) > 2000: _REPO.clear()
        _REPO[f] = (time.time(), r)
    return r


def _mine(name, stem):
    """Whether a file name in the design's folder belongs to the design: every sheet, and the board, project and rules of its own name."""
    return name.endswith(".kicad_sch") or name in (stem + ".kicad_pcb", stem + ".kicad_pro", stem + ".kicad_dru")


def files_of(f):
    """The design's files as they are on disk now."""
    f = Path(f); out = []
    for x in sorted(f.parent.iterdir()):
        try:
            if _mine(x.name, f.stem) and not x.is_symlink() and x.is_file() and x.stat().st_size <= MAX_FILE: out.append(x)
        except OSError: pass
    return out[:MAX_FILES]


def _blob_id(x):
    """The id git would give this file's bytes, kept by size and time so an unchanged board is read once."""
    st = x.stat(); k = (str(x), st.st_size, st.st_mtime_ns)
    with _L:
        if k in _BLOB: return _BLOB[k]
    h = hashlib.sha1(b"blob %d\0" % st.st_size)
    with x.open("rb") as s:
        for b in iter(lambda: s.read(1 << 20), b""): h.update(b)
    with _L:
        if len(_BLOB) > 4000: _BLOB.clear()
        _BLOB[k] = h.hexdigest()
    return h.hexdigest()


def _tree(repo, rev, folder):
    """{path under the design's folder: (blob id, size)} for the KiCad files of one commit. Links and submodules are left out."""
    out = {}
    raw = _git(repo, "ls-tree", "-r", "-l", "-z", "--full-tree", rev, "--", *([folder + "/"] if folder else []))
    for e in raw.split(b"\0"):
        if not e: continue
        meta, _, name = e.partition(b"\t"); mode, kind, oid, size = meta.split()
        p = name.decode("utf-8", "surrogateescape")
        if kind != b"blob" or mode == b"120000" or not size.isdigit(): continue
        p = p[len(folder) + 1:] if folder else p
        if p.endswith(KICAD) or p in TABLES: out[p] = (oid.decode(), int(size))
    return out


def _what(names, stem):
    """What a revision touched, in the viewer's own words: board, schematic, rules."""
    w = []
    if stem + ".kicad_pcb" in names: w.append("board")
    if any(n.endswith(".kicad_sch") for n in names): w.append("schematic")
    if any(n.endswith((".kicad_dru", ".kicad_pro")) for n in names): w.append("rules")
    return w


def commits(f):
    """The commits that touched the design, newest first: {rev, id, t, title, body, files, what, n}. Read again only when the repo's HEAD moves."""
    repo, folder = repo_of(f); stem = Path(f).stem
    if not repo: return []
    try: head = _git(repo, "rev-parse", "--verify", "HEAD").decode().strip()
    except RuntimeError: return []   # a repo with no commit yet
    k = (str(repo), folder, stem)
    with _L:
        c = _HIST.get(k)
        if c and c[0] == head: return c[1]
    since = [head]   # a repo that moved on is read from where it was: a big one is walked once
    if c:
        try: _git(repo, "merge-base", "--is-ancestor", c[0], head); since = [head, "^" + c[0]]
        except RuntimeError: c = None   # history was rewritten
    esc = lambda s: re.sub(r"([\\*?\[\]])", r"\\\1", s); pre = esc(folder) + "/" if folder else ""
    spec = [f":(top,glob){pre}{n}" for n in ("*.kicad_sch", *(esc(stem) + e for e in (".kicad_pcb", ".kicad_pro", ".kicad_dru")))]
    raw = _git(repo, "log", "-n", str(MAX_REVS + 1), "--no-show-signature", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-only", "-z", "--format=%x01%H%x02%h%x02%ct%x02%s%x02%b%x03", *since, "--", *spec)
    out = []
    for part in raw.decode("utf-8", "replace").split("\x01")[1:]:
        info, _, names = part.partition("\x03"); a = info.split("\x02", 4)
        if len(a) < 5: continue
        ns = sorted({n.strip("\n").rsplit("/", 1)[-1] for n in names.split("\0") if n.strip("\n")})
        out.append({"rev": a[1], "id": a[0], "t": int(a[2]), "title": "" if a[3].strip() in AUTO else a[3].strip()[:300], "body": a[4].strip()[:2000], "files": ns, "what": _what(ns, stem)})
    if c: out += [dict(r) for r in c[1]]
    more = len(out) > MAX_REVS or bool(c and c[1] and c[1][0]["n"] is None); out = out[:MAX_REVS]
    for i, r in enumerate(out): r["n"] = None if more else len(out) - i   # a number only when the whole history is here to count
    with _L:
        if len(_HIST) > 300: _HIST.clear()
        _HIST[k] = (head, out)
    return out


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


def state(f):
    """The newest revision, cheap enough to ask every few seconds: {sig, t, settled, draft, changed, what, rev, n, title, saved, total}.
    sig changes when any of the design's files does. draft: some differ from the last commit; changed names them."""
    f = Path(f).resolve(); fs = files_of(f); now = time.time()
    if f not in fs: raise Gone(f.name)
    st = {x: x.stat() for x in fs}; t = max(s.st_mtime for s in st.values())
    sig = hashlib.sha256("\n".join(f"{x.name}\t{s.st_size}\t{s.st_mtime_ns}" for x, s in st.items()).encode()).hexdigest()[:16]
    cs = commits(f); last = cs[0] if cs else None; r = {"sig": sig, "t": t, "settled": now - t > SETTLE or t > now + 60, "draft": False, "changed": [], "what": [], "total": len(cs)}
    if last:
        repo, folder = repo_of(f); was = {n: v[0] for n, v in _tree_kept(repo, last["id"], folder).items() if _mine(n, f.stem)}
        here = {x.name: _blob_id(x) for x in fs}
        r["changed"] = sorted(n for n in set(was) | set(here) if was.get(n) != here.get(n))
        r["draft"] = bool(r["changed"])
        r.update(rev=last["rev"], n=last["n"], title=last["title"], saved=last["t"])
    else: r.update(draft=True, changed=sorted(x.name for x in fs), rev=None, n=None, title="", saved=None)
    r["what"] = _what(r["changed"], f.stem) if r["draft"] else last["what"]
    r.update((_who(f, last["t"] if last else None, t) if r["draft"] else _who(f, cs[1]["t"] if len(cs) > 1 else None, last["t"])) or {})
    return r


_TREES = {}
def _tree_kept(repo, rev, folder):
    """_tree for one full commit id: it never changes, so it is kept."""
    k = (str(repo), rev, folder)
    with _L:
        if k in _TREES: return _TREES[k]
    v = _tree(repo, rev, folder)
    with _L:
        if len(_TREES) > 500: _TREES.clear()
        _TREES[k] = v
    return v


def history(f):
    """Every revision for the list, newest first; the draft, when there is one, comes first with rev "draft"."""
    s = state(f); f = Path(f).resolve(); rs = commits(f)
    cs = [{**{k: v for k, v in r.items() if k != "id"}, **(_who(f, rs[i + 1]["t"] if i + 1 < len(rs) else None, r["t"]) or {})} for i, r in enumerate(rs)]
    d = [{"rev": "draft", "t": s["t"], "title": "", "body": "", "files": s["changed"], "what": s["what"], "n": None, **{k: s[k] for k in ("who", "chat") if k in s}}] if s["draft"] else []
    return {"now": s, "revs": d + cs, "more": bool(cs) and cs[0]["n"] is None}


def at(f, rev):
    """The design's main file as it was at a revision from commits(): written from git's objects into the cache, once per content."""
    f = Path(f).resolve(); c = next((r for r in commits(f) if r["rev"] == rev or r["id"] == rev), None)
    if not c: raise Gone("no such revision")
    repo, folder = repo_of(f); tree = _tree_kept(repo, c["id"], folder)
    if f.name not in tree: raise Gone(f"{f.name} wasn't there yet in that revision")
    want = {n: v for n, v in tree.items() if v[1] <= MAX_FILE and not any(p in ("", ".", "..") for p in n.split("/"))}
    if f.name not in want or len(want) > MAX_FILES or sum(v[1] for v in want.values()) > MAX_ALL: raise ValueError("that revision is too big to show")
    key = hashlib.sha256("\n".join(f"{n}\t{v[0]}" for n, v in sorted(want.items())).encode("utf-8", "surrogateescape")).hexdigest()[:24]
    d = CACHE / ("rev-" + key)
    with _L: lk = _RLOCK.setdefault(key, threading.Lock())
    with lk:
        if d.is_dir() and (d / f.name).is_file(): os.utime(d); return d / f.name
        tmp = CACHE / f"rev-{key}.{os.getpid()}.tmp"; shutil.rmtree(tmp, ignore_errors=True); tmp.mkdir(parents=True)
        names = sorted(want); raw = _git(repo, "cat-file", "--batch", data="".join(want[n][0] + "\n" for n in names).encode(), timeout=60); i = 0
        for n in names:
            j = raw.index(b"\n", i); head = raw[i:j].split()
            if len(head) != 3 or head[1] != b"blob": raise RuntimeError("git has lost part of that revision")
            size = int(head[2]); p = tmp / n; p.parent.mkdir(parents=True, exist_ok=True); p.write_bytes(raw[j + 1:j + 1 + size]); i = j + 2 + size
        shutil.rmtree(d, ignore_errors=True); tmp.rename(d)
    _trim(d)
    return d / f.name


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

def mark(f, rev=""):
    """The revision a comment or an answer is about, kept with it: {rev, n, t} for a commit, {rev, n: None, t, draft} for files saved since rev."""
    if rev:
        c = next((r for r in commits(f) if r["rev"] == rev or r["id"] == rev), None)
        if not c: raise Gone("no such revision")
        return {"rev": c["rev"], "n": c["n"], "t": c["t"]}
    s = state(f)
    return {"rev": s["rev"], "n": None, "t": int(s["t"]), "draft": True} if s["draft"] else {"rev": s["rev"], "n": s["n"], "t": s["saved"]}


def named(f, notes):
    """The notes with each "on" as it stands now: a draft that has been committed since goes by its revision's number."""
    cs = commits(f); by = {c["rev"]: i for i, c in enumerate(cs)}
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
    """The file the viewer keeps a design's comments under: its board, or the schematic when it has none. (file, doc)"""
    f = Path(a).expanduser(); f = f if f.is_absolute() or f.exists() else HOME / a
    if f.is_dir(): f = next(iter(sorted(f.glob("*.kicad_pcb")) + sorted(f.glob("*.kicad_sch"))), f)
    b = f.with_suffix(".kicad_pcb"); f = (b if b.is_file() else f).resolve()
    if not f.is_file() or f.suffix not in (".kicad_pcb", ".kicad_sch"): sys.exit(f"no KiCad board or schematic at {a}")
    if not f.is_relative_to(HOME.resolve()): sys.exit("that design is outside the home folder")
    return f, "path:" + f.relative_to(HOME.resolve()).as_posix()


def cli_comments(a, everything=False):
    import cad
    f, doc = _design(a); ns = named(f, cad.notes_do({"doc": doc})["notes"]); on = on_words(mark(f))
    show = [n for n in ns if everything or (n.get("status") != "done" and n.get("sent"))]
    wait = sum(1 for n in ns if n.get("status") != "done" and not n.get("sent"))
    print(f"{f.name}, now {on}: {len(show)} comment{'' if len(show) == 1 else 's'}" + (f" ({wait} more not sent yet: still being written, leave them)" if wait else ""))
    for n in show:
        at = f" at ({', '.join(f'{v:g}' for v in n['at'])}) mm" if n.get("at") and n["view"] != "3d" else ""
        where = {"3d": "3D", "board": "board", "sch": "schematic"}[n["view"]] + (f" sheet {n['sheet']}" if n.get("sheet") else "")
        print(f"\n#{n['id']} [{n['status']}] {n.get('target') or 'no part'}, {where}{at}" + (f", on {on_words(n['on'])}" if n.get("on") else "") + f": {n['text']}")
        for r in n.get("replies") or []: print(f"   {r['by'] or 'the person'}" + (f", fixed in {on_words(r.get('on'))}" if r.get("fixed") else "") + f": {r['text']}")
    if show: print(f"\nAnswer one, on standard input: python3 {Path(__file__).resolve()} answer {doc[5:]} NUMBER [--fixed]")


def cli_answer(a, nid, words, fixed):
    import cad
    f, doc = _design(a); who = os.environ.get("HIVE_NAME") or "agent"
    n = next((n for n in cad.notes_do({"doc": doc})["notes"] if n["id"] == nid), None)
    if not n: sys.exit(f"no comment {nid} on {f.name}")
    if fixed and n.get("on") and (on := mark(f)) and (on["rev"], on.get("draft"), on["t"]) == (n["on"].get("rev"), n["on"].get("draft"), n["on"].get("t")):
        sys.exit(f"the design hasn't changed since comment {nid} was made: save the fix first, or answer without --fixed")
    cad.notes_do({"doc": doc, "do": "reply", "id": nid, "text": words, "by": who, "fixed": fixed, "on": mark(f)})
    print(f"answered comment {nid} on {f.name}" + (f", fixed in {on_words(mark(f))}" if fixed else ""))


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    a = [x for x in sys.argv[1:] if not x.startswith("--")]; flags = {x for x in sys.argv[1:] if x.startswith("--")}
    if len(a) == 2 and a[0] == "comments" and flags <= {"--all"}: cli_comments(a[1], bool(flags))
    elif len(a) == 3 and a[0] == "answer" and a[2].lstrip("#").isdigit() and flags <= {"--fixed"}:
        w = sys.stdin.read().strip()
        if not w: sys.exit("write the answer on standard input")
        cli_answer(a[1], int(a[2].lstrip("#")), w, bool(flags))
    else: sys.exit(__doc__.split("For an agent", 1)[1].join(["For an agent", ""]))
