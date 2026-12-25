#!/usr/bin/env python3
"""The ray-traced picture that fades in over a board's Real look once the view rests (web/js/preview/model3d.js). KRB-Renderer's krbr (MIT) draws
it, a program of its own outside this folder: without it, or without a graphics card, the look stays as it is.

ask() is the app's side. A board on show has one helper: this file run as a program, in a memory scope of its own. The helper gives krbr a copy of
the board, hands it each view, and keeps each picture as a WebP beside the board's model.glb. It ends when the app lets go of it, or when nobody
has asked for IDLE seconds."""
import importlib.util, io, json, os, re, secrets, shutil, subprocess, sys, tempfile, threading, time
from pathlib import Path
from types import SimpleNamespace

KRBR = Path(os.environ.get("HIVE_KRBR") or Path.home() / "tools" / "hive-tools" / "krb-renderer" / "krbr")
STEPS = 32, 256   # rays per pixel: a first picture after about 3 seconds, then a clean one
FOV = 35          # degrees, the 3D view's own camera
IDLE = 120        # seconds without a question until a board leaves the card
MOST = 2          # boards on the card at a time
TURN = 20         # seconds a page that stopped asking keeps its turn
WAIT = 3          # seconds a question is held; then the page asks again
STUCK = 90        # seconds a picture may take
AGAIN = 600       # seconds until a board that couldn't be drawn is tried again
KEEP = 12         # pictures a helper leaves lying: their pages have fetched the older ones
_C = threading.Condition(); _ON, _NO, _ASK = {}, {}, {}   # the boards on the card, those that can't be drawn, each page's question


def here():
    """Whether this machine has the ray tracer, and a card for it."""
    return os.access(KRBR, os.X_OK) and ("HIVE_KRBR" in os.environ or any(Path("/dev").glob("nvidia[0-9]*")) or any(Path("/dev/dri").glob("renderD*")))


class _Run:
    """One board on the card: its helper, the view it draws (job) and each page's last one (jobs), with the pictures that came of it. Used with _C held."""
    def __init__(self, key, cmd, still):
        self.key, self.n, self.job, self.jobs, self.at = key, 0, None, {}, time.monotonic()
        self.p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, errors="replace")
        threading.Thread(target=self._read, args=(still,), name="ray", daemon=True).start()

    def busy(self): j = self.job; return j and not j.bad and len(STEPS) not in j.got and time.monotonic() - j.at < TURN

    def give(self, who, view):
        self.n += 1; self.job = j = SimpleNamespace(n=self.n, who=who, view=view, got={}, bad="", at=time.monotonic(), since=time.monotonic())
        self.jobs = {**{w: x for w, x in self.jobs.items() if self.n - x.n < KEEP // len(STEPS)}, who: j}   # the pictures of those before are gone
        try: self.p.stdin.write(json.dumps([self.n, *view]) + "\n"); self.p.stdin.flush()
        except (OSError, ValueError): pass   # it has ended: _read is about to say so
        return j

    def end(self):
        if _ON.get(self.key) is self: del _ON[self.key]
        try: self.p.stdin.close()
        except OSError: pass

    def _read(self, still):
        why = "the ray tracer stopped"
        for line in self.p.stdout:
            try: d = json.loads(line)
            except ValueError: continue
            if d.get("ready") and not still():   # saved again while it was being copied: the page is about to get the new one
                with _C: self.end(); _C.notify_all()
                continue
            with _C:
                if "over" in d: why = d["over"]
                elif self.job and d.get("n") == self.job.n:
                    if d.get("f"): self.job.got[d["step"]] = d["f"]
                    else: self.job.bad = d.get("why") or "it couldn't be drawn"
                _C.notify_all()
        with _C:
            self.end()
            if len(_NO) > 200: _NO.clear()
            if why: _NO[self.key] = time.monotonic(), why
            _C.notify_all()
        self.p.wait()


def ask(key, who, view, step, start, still):
    """The board KEY from VIEW (width, height, then the eye and what it looks at, in mm) for the page WHO: {f, more}, or None while it is being drawn, and the
    page asks again. start() gives the helper's command; still() says whether the board is still the one KEY was made of. RuntimeError: there won't be one."""
    end, me, cmd = time.monotonic() + WAIT, object(), None if key in _ON else start()
    with _C:
        _ASK[who] = me; _C.notify_all()   # a page has one question at a time: its last one ends here
        try:
            while _ASK.get(who) is me:
                now = time.monotonic(); t, why = _NO.get(key, (0, "")); r = _ON.get(key)
                if why and now - t < AGAIN: raise RuntimeError(why)
                if not r and not cmd: return None   # it has ended
                if not r:
                    old = min(_ON.values(), key=lambda x: x.at) if len(_ON) >= MOST else None
                    if old and not old.busy(): old.end(); old = None
                    if not old: r = _ON[key] = _Run(key, cmd, still); cmd = None
                if r:
                    r.at = now; j = r.jobs.get(who)
                    if not j or j.view != view or j is not r.job and max(j.got, default=0) < step:   # not drawn yet, or another page's came between
                        j = None if r.busy() and r.job.who != who else r.give(who, view)   # another page's picture is finished first
                    if j:
                        j.at = now; best = max(j.got, default=0)
                        if best >= step: return {"f": j.got[best], "more": best < len(STEPS)}
                        if j.bad: del r.jobs[who]; raise RuntimeError(j.bad)   # said once: the next question tries that view again
                        if now - j.since > STUCK: r.end(); _NO[key] = now, "the ray tracer is stuck"; continue
                if now >= end: return None
                _C.wait(end - now)
        finally:
            if _ASK.get(who) is me: del _ASK[who]


# ---------- the helper ----------
def _beside(name):
    """A module beside this one: this file runs by itself too, with -I."""
    if name not in sys.modules:
        s = importlib.util.spec_from_file_location(name, Path(__file__).resolve().with_name(name + ".py")); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); sys.modules[name] = m
    return sys.modules[name]


B = _beside("pcbbody")   # how a board names its models, and where they are


def copy(board, models, missing, work):
    """The board as krbr is to read it, in WORK: each part's 3D model by its full path, without those that are hidden or not there. MISSING names the files KiCad
    didn't find either. RuntimeError when one more can't be found: its part would go from the picture as it fades in."""
    t = board.read_text(encoding="utf-8", errors="replace"); out, at, lost = [], 0, set()
    for m in B._MODEL.finditer(t):
        if m.start() < at: continue
        name = B.name_of(m); end = B.close(t, m.start()); hidden = B._HIDDEN.match(t, m.end(), end)
        if name.startswith("kicad-embed:"): raise RuntimeError("a part's 3D model is kept inside the board file")
        f = None if hidden else B.file(name, board, models)
        if not f and not hidden: lost.add(B.last(name))   # cut as cad.py cuts the names KiCad gives
        out.append(t[at:m.start()] + ('(model "%s"' % str(f).replace("\\", "\\\\").replace('"', '\\"') if f else "")); at = m.end() if f else end
    more = lost - set(missing)
    if more and len(missing) < 40: raise RuntimeError("a part's 3D model wasn't found: " + sorted(more)[0])   # cad.py keeps 40 names
    to = work / board.name; to.write_text("".join(out) + t[at:], encoding="utf-8")
    pro = board.with_suffix(".kicad_pro")
    if pro.is_file(): shutil.copyfile(pro, to.with_suffix(".kicad_pro"))   # the print's ${VARIABLES} are in there
    return to


def _feed(p, gone):
    """Each view the app gives, in krbr's words. When the app lets go, krbr is ended, and with it main()'s loop."""
    for line in sys.stdin:
        n, w, h, *at = json.loads(line)
        try: p.stdin.write(f"{n} {w} {h} {','.join(map(str, STEPS))} {' '.join(map(str, at))} 0 1 0 {FOV} {n}.png\n"); p.stdin.flush()
        except OSError: return
    gone.set(); p.terminate()


def main(krbr, cli, board, out):
    from PIL import Image
    say = lambda **d: print(json.dumps(d), flush=True)
    out, word, kept, p, gone, over = Path(out), secrets.token_hex(4), [], None, threading.Event(), "the ray tracer stopped"
    for x in out.glob("ray-*"):   # what a helper that was killed left
        if time.time() - x.stat().st_mtime > 3600: shutil.rmtree(x, ignore_errors=True) if x.is_dir() else x.unlink(missing_ok=True)
    work = Path(tempfile.mkdtemp(prefix="ray-", dir=out))
    try:
        models = Path(cli).resolve().parent.parent / "share" / "kicad" / "3dmodels"
        try: missing = json.loads((out / "model.json").read_text()).get("missing") or []
        except (OSError, ValueError): missing = []
        b = copy(Path(board), models, missing, work)
        env = {**os.environ, "PATH": os.pathsep.join([str(Path(cli).parent), os.environ.get("PATH", "")]), "KICAD10_3DMODEL_DIR": str(models)}   # it asks kicad-cli for the lettering
        with open(work / "log", "wb") as log:   # started here in the main thread: it dies with the thread that starts it
            p = subprocess.Popen([krbr, "serve", b.name, "--real", "--transparent", "--include-dnp", "--spectral", "--fresh", "--idle", str(IDLE)],
                                 stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, cwd=work, env=env, text=True, errors="replace")
        threading.Thread(target=_feed, args=(p, gone), daemon=True).start()
        ready, done = False, {}
        for line in p.stdout:
            w = line.split(None, 2)
            if w[:1] == ["ready"]: ready = True; say(ready=True)
            elif w[:1] == ["fail"] and w[1].isdigit(): say(n=int(w[1]), why=(w[2:] or ["it couldn't be drawn"])[0].strip()[:300])
            elif w[:1] == ["done"]:
                n = int(w[1]); step = done[n] = done.get(n, 0) + 1; name = f"ray-{word}-{n}-{step}.webp"
                try: im = Image.open(io.BytesIO((work / f"{n}.png").read_bytes())); im.save(work / "w.webp", quality=90, method=2); os.replace(work / "w.webp", out / name)
                except (OSError, SyntaxError) as e:   # the next step can be writing over it by now
                    if step >= len(STEPS): say(n=n, why=str(e)[:300])
                    continue
                say(n=n, step=step, f=name); kept.append(out / name)
                while len(kept) > KEEP: kept.pop(0).unlink(missing_ok=True)
                for x in work.glob("*.png"):
                    if x.stem.isdigit() and int(x.stem) < n: x.unlink(missing_ok=True)
        if p.wait() == 0 and ready or gone.is_set(): over = ""
        else: over = " | ".join((work / "log").read_text(errors="replace").strip().splitlines()[-3:])[-300:] or over
    except (OSError, ValueError, RuntimeError) as e: over = str(e)[:300] or type(e).__name__
    finally:
        if p and p.poll() is None: p.kill(); p.wait()
        for x in kept: x.unlink(missing_ok=True)
        shutil.rmtree(work, ignore_errors=True)
        try: say(over=over)
        except OSError: pass


if __name__ == "__main__": main(*sys.argv[1:5])
