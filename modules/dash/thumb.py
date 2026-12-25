#!/usr/bin/env python3
"""Small pictures for the list of designs. get() answers at once: the picture when it is drawn, None while it waits its turn, D.Gone when
there is none to be had. One thread draws, one file at a time, each in a job of its own (thumbdraw.py, with a memory and a time limit)."""
import collections, os, re, shutil, subprocess, sys, tempfile, threading, time
from pathlib import Path

VERSION = 1            # bump when the drawings change, so old ones are drawn again
DRAW = Path(__file__).with_name("thumbdraw.py")
KINDS = re.compile(r"\.(kicad_pcb|kicad_sch|(?:gds|gdsii|gds2|oas)(?:\.gz)?|stl|glb|3mf|obj|step|stp|iges|igs|brep|wrl|vrml|csv|s[1-9]\d?p|raw|vcd|png|jpe?g|webp|zip|gbr|gtl|gbl|gts|gbs|gto|gbo|gtp|gbp|gko|gm1|drl|xln)$", re.I)
MESHED = re.compile(r"\.(step|stp|iges|igs|brep|wrl|vrml)$", re.I)   # through cad.model3d's GLB, which the viewer then finds ready
MESHED_MAX = 24 << 20  # a bigger one is meshed when somebody opens it, not for a small picture. From then on there is one
MEM, LIMIT = os.environ.get("HIVE_THUMB_MEM", "2G"), 180   # seconds: most take 3, on a crowded machine over 60
WAIT = 60              # asks kept; past it the one longest not asked again goes
FRESH = 30             # seconds: an ask repeated within them is on somebody's screen, and is drawn before the others
RETRY, SOON = 86400, 600   # seconds until a file that couldn't be drawn is tried again; sooner when it was the machine's doing (out of time, git busy)
KEEP, DAYS = 800, 60
_L = threading.Lock(); _Q = collections.OrderedDict(); _S = {"key": None, "on": False, "off": "", "n": 0}; _TIP = {}; _KEYS = {}


def can(name): return bool(KINDS.search(name))


def _blob(f, ref, D):
    """(git's id for the bytes to draw, their size), without writing a merged version out."""
    if not ref:
        if not f.is_file(): raise D.Gone("no such file")
        n = f.stat().st_size; return D._blob_id(f) if n <= D.MAX_FILE else "", n   # a bigger one isn't drawn, so its bytes needn't be read
    k = str(f.parent), ref; t, at = _TIP.get(k, (0, None))
    if time.monotonic() - t > 10 or at is None:   # a page of designs asks many times at once
        at = D._at(f, ref)
        if len(_TIP) > 500: _TIP.clear()
        _TIP[k] = time.monotonic(), at
    repo, folder, tip = at; got = D._tree_kept(repo, tip, folder, f).get(f.name) if tip else None
    if not got: raise D.Gone(f"{f.name} isn't in the merged version")
    return got


def get(rel, f, ref, D, cad):
    f = Path(f)
    if not can(f.name): raise D.Gone("no small picture for this kind of file")
    if _S["off"]: raise D.Gone(_S["off"])
    try: blob, size = _blob(f, ref, D)
    except (OSError, ValueError, RuntimeError) as e: raise D.Gone(str(e)) from None
    if size > cad.MAX_FILE: raise D.Gone("too big for a small picture")
    key = f"{blob}-{VERSION}{KINDS.search(f.name)[0].lower()}"; out = cad.CACHE / "thumbs" / (key + ".webp"); no = out.with_suffix(".no")
    try:
        t = out.stat().st_mtime
        if time.time() - t > 86400: os.utime(out)   # in use: the pruning goes by this
        return out
    except OSError: pass
    if size > MESHED_MAX and MESHED.search(f.name) and (ref or not _opened(f, blob, cad)): raise D.Gone("too big for a small picture until somebody opens it")
    try:
        if time.time() - no.stat().st_mtime < RETRY: raise D.Gone(no.read_text() or "it couldn't be drawn")
    except OSError: pass
    with _L:
        if key != _S["key"]:
            first = _Q[key][0] if key in _Q else (f, ref, blob, D, cad); _Q[key] = first, time.monotonic()   # keeps its place in the line
            while len(_Q) > WAIT: del _Q[min(_Q, key=lambda k: _Q[k][1])]
            if not _S["on"]: _S["on"] = True; threading.Thread(target=_work, name="thumbs", daemon=True).start()
    return None


def _opened(f, blob, cad):
    """Whether the viewer has meshed this big file already, so that its picture takes no more than any other. Its bytes are read once."""
    k = f.name, blob
    if k not in _KEYS:
        if len(_KEYS) > 500: _KEYS.clear()
        _KEYS[k] = cad._model_key(f)
    return cad.model_kept(_KEYS[k])


def _work():
    while True:
        with _L:
            if not _Q: _S.update(key=None, on=False); return
            now = time.monotonic(); key = next((k for k, (_, t) in _Q.items() if now - t < FRESH), None) or max(_Q, key=lambda k: _Q[k][1])
            job = _Q.pop(key)[0]; _S["key"] = key
        try: _draw(key, *job)
        except Exception as e: print(f"thumb: {job[0].name}: {type(e).__name__}: {e}", file=sys.stderr)   # one bad file never ends the line
        finally:
            with _L: _S["key"] = None


def _draw(key, f, ref, blob, D, cad):
    d = cad.CACHE / "thumbs"; d.mkdir(parents=True, exist_ok=True); out = d / (key + ".webp"); why, wait = "", RETRY
    if out.is_file() or _S["off"]: return
    own = Path(tempfile.mkdtemp(prefix=".thumb-", dir=cad.CACHE)); tmp = own / "out.webp"   # all it can write to where the sandbox is on
    try:
        try: src = D.at(f, "", ref) if ref else f
        except (RuntimeError, D.Busy): wait = SOON; raise
        if MESHED.search(f.name): r = cad.model3d(src); src = cad.cache_file(r["key"], r["f"])
        env = {"OPENBLAS_NUM_THREADS": "1", "OMP_NUM_THREADS": "1"}
        cmd = cad._scoped(["nice", "-n", "15", *cad.S.boxed([sys.executable, "-I", str(DRAW), str(src), str(tmp)], own, env)])
        p = subprocess.run(["MemoryMax=" + MEM if a == "MemoryMax=" + cad.JOB_MEM else a for a in cmd], capture_output=True, text=True, timeout=LIMIT, env={**os.environ, **env})
        if p.returncode == 3: _S["off"] = "this machine can't draw small pictures: " + p.stderr.strip()[-200:]; return
        if p.returncode or not cad.S.ok(tmp, own): why = "too big for a small picture" if p.returncode in (-9, 137) else p.stderr.strip()[-300:] or "it couldn't be drawn"
        if not ref and D._blob_id(f) != blob: return   # saved again meanwhile: what came out belongs to neither version
        if not why: tmp.replace(out)
    except subprocess.TimeoutExpired: why, wait = "it took too long to draw", SOON
    except cad.S.NoBox as e: why, wait = str(e), SOON
    except (OSError, KeyError, ValueError, RuntimeError) as e: why = str(e.args[-1] if e.args else e)[-300:] or type(e).__name__
    finally: shutil.rmtree(own, ignore_errors=True)
    if why: no = out.with_suffix(".no"); no.write_text(why); t = time.time() - RETRY + wait; os.utime(no, (t, t))
    _S["n"] += 1
    if _S["n"] % 50 == 1: prune(d)


def prune(d):
    """The ones nobody has seen for DAYS, and the longest unseen past KEEP."""
    fs = []
    for p in d.iterdir():
        try: fs.append((p.stat().st_mtime, p))
        except OSError: pass
    fs.sort(key=lambda x: x[0]); old = time.time() - DAYS * 86400
    for i, (t, p) in enumerate(fs):
        if t < old or i < len(fs) - KEEP: p.unlink(missing_ok=True)
