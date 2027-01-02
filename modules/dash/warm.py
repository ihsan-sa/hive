#!/usr/bin/env python3
"""Draws designs before somebody opens them: the first drawing of a board, a schematic or a 3D file takes 2 to 30 s, a kept one next to nothing.
One thread draws, one file at a time, through cad.py and into its cache, so the viewer finds the drawing there. First come the designs on somebody's
screen: the 3D and the Real look of a board that was just opened, then the designs of a list. With nothing waiting it looks every TICK for designs
changed lately. Its jobs give way to everything else on the machine (cad.AHEAD), until somebody opens the very file it is at (hurry)."""
import collections, os, re, shutil, subprocess, sys, threading, time
from pathlib import Path

KINDS = re.compile(r"\.(?:kicad_pcb|kicad_sch|step|stp|iges|igs|brep|wrl|vrml|stl|3mf|obj)$", re.I)
TICK, LATELY, MOST, PER = 120, 3 * 86400, 10, 4   # seconds between looks; projects changed within LATELY, at most MOST of them, PER designs of each
REST = 90              # seconds a file must have been left alone: an agent at work saves it again and again
FREE = float(os.environ.get("HIVE_WARM_FREE_GB", "5"))   # GB of memory that must be free, or nothing is drawn ahead
AGAIN, FAILED = 6 * 3600, 86400   # seconds until a drawn one is looked at again (a part's model or a sheet may have changed), and one that failed
WAIT = 60              # designs kept in the line
CACHE_DAYS, CACHE_MB = 30, 4000   # on a disk with room it is more (_room)
_L = threading.Condition(); _Q = collections.OrderedDict(); _DONE = {}; _S = {"on": False, "now": None, "job": None, "pruned": 0.0}


def can(name): return bool(KINDS.search(name))


def _free():
    try: return int(re.search(r"MemAvailable:\s+(\d+)", Path("/proc/meminfo").read_text())[1]) / 1048576
    except (OSError, TypeError): return FREE   # no such file (a Mac): it can't tell


def _room(d):
    """MB the kept drawings may take: a tenth of what is free on the disk of D, 4 GB at least and 16 at most. A busy day fills 4 GB in 7 hours, and what is dropped is drawn again when somebody opens it."""
    try: return min(4 * CACHE_MB, max(CACHE_MB, shutil.disk_usage(d).free // 10 ** 7))
    except OSError: return CACHE_MB


def _mark(f, ref, D):
    """What is drawn, told without reading it: the file, or the newest merge of the branch it is read from."""
    if ref: return D._at(f, ref)[2]
    st = f.stat(); return st.st_mtime_ns, st.st_size


def soon(items, first=False, asked=False):
    """Queue [(file, ref)], the likeliest first. FIRST: before all that waits. ASKED: somebody has it open, so it is drawn though it was saved just now."""
    if not _S["on"]: return
    with _L:
        for f, ref in (reversed(items) if first else items):
            if not can(f.name): continue
            k = str(f), ref or ""; _Q[k] = Path(f), ref, asked or (k in _Q and _Q[k][2])
            if first: _Q.move_to_end(k, last=False)
        while len(_Q) > WAIT: _Q.popitem()
        _L.notify()


def opened(f, ref):
    """Somebody opens this design: what is being drawn of it now goes at full speed, and the rest of it is next."""
    if not _S["on"]: return
    now = _S["now"]
    if now and now[1] == (ref or "") and Path(now[0]).with_suffix("") == Path(f).with_suffix(""): hurry()   # a board and its schematic are one design
    soon([(f, ref)], first=True, asked=True)


def hurry():
    job = _S["job"]
    if not job or job["fast"]: return
    job["fast"] = True; unit = job.get("unit")
    if unit: subprocess.Popen(["systemctl", "--user", "set-property", "--runtime", unit + ".scope", "CPUWeight=1000"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


def draw(f, ref, D, cad):
    """All that the viewer asks for this design, each kept by cad.py under the hash of the bytes. The names of what failed."""
    n = f.name.lower(); g = D.at(f, "", ref, models=True) if ref else f; s = g.with_suffix(".kicad_sch"); bad = []
    if n.endswith(".kicad_pcb"): todo = [(cad.pcb, g), *([(cad.sch, s)] if s.is_file() and cad.S.ok(s) else []), (cad.pcb_glb, g), (cad.pcb_real, g)]
    else: todo = [(cad.sch if n.endswith(".kicad_sch") else cad.model3d, g)]
    for make, x in todo:
        try:
            r = make(x)
            if make == cad.pcb: cad.drawn(f, ref, r["sha"])   # what is shown first after the next save
            if make == cad.pcb_glb: cad.drawn(f, ref, r["key"], "3d")
        except (OSError, KeyError, ValueError, RuntimeError, subprocess.SubprocessError) as e: bad.append(f"{make.__name__}: {type(e).__name__}: {str(e)[-200:]}")
    return bad


def _one(f, ref, asked, D, cad):
    """Draw this one, if it isn't drawn yet and nobody is still working on it."""
    k = str(f), ref or ""
    try: mark = _mark(f, ref, D)
    except (OSError, ValueError, RuntimeError): return
    was = _DONE.get(k)
    if was and was[0] == mark and time.time() < was[1]: return
    if not ref and not asked and time.time() - mark[0] / 1e9 < REST: return
    job = {"fast": False}
    with _L: _S.update(now=k, job=job)
    cad.AHEAD.job = job; bad = ["it didn't end"]
    try: bad = draw(f, ref, D, cad)
    finally:
        cad.AHEAD.job = None
        with _L: _S.update(now=None, job=None)
        gone = not ref and not f.exists()   # deleted or renamed while it was drawn: not a failure, and nothing to remember
        if len(_DONE) > 2000: _DONE.clear()
        if not gone: _DONE[k] = mark, time.time() + (FAILED if bad else AGAIN)
    bad = [x for x in bad if "this board is empty so far" not in x]   # a board just begun is no failure to report
    if bad and not gone: print(f"warm: {f.name}: {'; '.join(bad)}", file=sys.stderr)


def lately(L, ok, real):
    """The newest designs of the projects changed lately, by the page's own rules for what may be shown: a page of each project before the next of any."""
    ps = [p for p in L.projects()["projects"] if ok(["projects", *p["project"].split("/")]) and time.time() - p["newest"].get("t", 0) < LATELY][:MOST]
    rows = [L.page(p["project"], ok)["designs"][:PER] for p in ps]
    return [x for i in range(PER) for r in rows if i < len(r) for x in L.files([r[i]], ok, real)]


def _work(L, cad, ok, real):
    at = 0.0
    while True:
        with _L:
            if not _Q: _L.wait(max(1, at - time.monotonic()))
            k = next(iter(_Q), None); item = _Q.pop(k) if k else None
        try:
            if item:
                while _free() < FREE: time.sleep(10)
                _one(*item, L.D, cad)
            elif time.monotonic() >= at:
                at = time.monotonic() + TICK
                if time.time() - _S["pruned"] > 3600: _S["pruned"] = time.time(); cad.prune(CACHE_DAYS, _room(cad.CACHE))
                if _free() >= FREE: soon(lately(L, ok, real))
        except Exception as e: print(f"warm: {type(e).__name__}: {e}", file=sys.stderr); time.sleep(1)   # one bad file never ends the line


def start(L, cad, ok, real):
    with _L:
        if _S["on"] or os.environ.get("HIVE_WARM") == "off": return
        _S["on"] = True
    threading.Thread(target=_work, args=(L, cad, ok, real), name="warm", daemon=True).start()
