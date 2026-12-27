#!/usr/bin/env python3
"""The ray-traced picture that fades in over a board's Real look once the view rests (web/js/preview/model3d.js). KRB-Renderer's krbr (MIT) draws
it, a program of its own outside this folder: without it, or without a graphics card, the look stays as it is.

ask() is the app's side. A board on show has one helper: this file run as a program, in a memory scope of its own. The helper gives krbr a copy of
the board, hands it each view, and keeps each picture as a WebP beside the board's model.glb. It ends when the app lets go of it, or when nobody
has asked for IDLE seconds."""
import base64, importlib.util, io, json, os, re, secrets, shutil, subprocess, sys, tempfile, threading, time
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
FULL = re.compile(r"out of (?:device |video |gpu )?memory|OUT_OF_DEVICE_MEMORY", re.I)   # krbr's words when the graphics card has no memory left for the board
MORE = 256        # MB more free on the card than when a board didn't fit: then it is tried again before AGAIN
KEEP = 12         # pictures a helper leaves lying: their pages have fetched the older ones
ROOM = int(os.environ.get("HIVE_RAY_ROOM_MB") or 4096) << 20   # bytes of memory to be free before a board goes on the card: krbr takes 2 to 3 GB for one. 0: don't look
BIG = 256 << 20   # bytes a 3D model inside a board may unpack to
_C = threading.Condition(); _ON, _NO, _ASK = {}, {}, {}   # the boards on the card, those that can't be drawn (when, why, and how much of the card was free if it was too full), each page's question


def here():
    """Whether this machine has the ray tracer, and a card for it."""
    return os.access(KRBR, os.X_OK) and ("HIVE_KRBR" in os.environ or any(Path("/dev").glob("nvidia[0-9]*")) or any(Path("/dev/dri").glob("renderD*")))


CG = Path("/sys/fs/cgroup")
def _left(g):
    """Bytes the memory group G can take before the kernel slows down all that is in it, or ends some of it, counting the file cache it can drop. None without a limit."""
    top = [int(x) for x in ((g / n).read_text() for n in ("memory.high", "memory.max")) if x.strip() != "max"]
    if not top: return None
    m = dict(x.split() for x in (g / "memory.stat").read_text().splitlines())
    return min(top) - int((g / "memory.current").read_text()) + int(m["inactive_file"]) + (int(m["active_file"]) + int(m["slab_reclaimable"])) // 2


def _free(cmd):
    """Bytes of memory there are for what CMD starts: the machine's, or fewer where a group it will be in has a limit. None where nothing says so, as on a Mac."""
    got = []
    try:
        got += [int(x.split()[1]) << 10 for x in Path("/proc/meminfo").read_text().splitlines() if x.startswith("MemAvailable:")]
        if cmd[0] == "systemd-run": g = CG / "user.slice/user-{0}.slice/user@{0}.service/app.slice".format(os.getuid())   # where a scope of its own goes (cad.py's _scoped)
        else: g = CG / Path("/proc/self/cgroup").read_text().split("0::/")[-1].strip()
        around = [x for x in (g, *g.parents) if CG in (x, *x.parents)]
    except (OSError, ValueError, IndexError): around = []
    for x in around:
        try: got.append(_left(x))
        except (OSError, ValueError, KeyError): pass   # the one around them all has no such files
    return min((x for x in got if x is not None), default=None)


def _room(cmd):
    """Whether there is memory for one more board. One that is still being read in hasn't taken its share yet, so it counts as a whole one. Used with _C held."""
    free = _free(cmd) if ROOM else None
    return free is None or free >= ROOM * (1 + sum(not r.up for r in _ON.values()))


def _card():
    """MB of memory free on the graphics card, the emptiest one where there are several. None where nothing says so."""
    try: return max(int(x) for x in subprocess.run(["nvidia-smi", "--query-gpu=memory.free", "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=3).stdout.split())
    except (OSError, ValueError, subprocess.SubprocessError): return None


class _Run:
    """One board on the card: its helper, whether krbr has read it in (up), the view it draws (job) and each page's last one (jobs), with the pictures that came of it. card: MB
    free on the graphics card before it. Used with _C held."""
    def __init__(self, key, cmd, still, card):
        self.card = card; self.key, self.n, self.job, self.jobs, self.at, self.up = key, 0, None, {}, time.monotonic(), False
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
                elif d.get("ready"): self.up = True
                elif self.job and d.get("n") == self.job.n:
                    if d.get("f"): self.job.got[d["step"]] = d["f"]
                    else: self.job.bad = d.get("why") or "it couldn't be drawn"
                _C.notify_all()
        with _C:
            self.end()
            if len(_NO) > 200: _NO.clear()
            if why: _NO[self.key] = time.monotonic(), why, self.card
            _C.notify_all()
        self.p.wait()


def ask(key, who, view, step, start, still):
    """The board KEY from VIEW (width, height, then the eye and what it looks at, in mm) for the page WHO: {f, more}, or None while it is being drawn, and the
    page asks again. {busy: True}: the graphics card is too full for it, and the page asks again later. start() gives the helper's command; still() says whether the board is still the one KEY was made of. RuntimeError: there won't be one.
    Short of memory it waits too: a board nobody draws now makes room, and nothing starts until there is ROOM."""
    end, me, cmd = time.monotonic() + WAIT, object(), None if key in _ON else start(); card = _card() if cmd else None
    with _C:
        _ASK[who] = me; _C.notify_all()   # a page has one question at a time: its last one ends here
        try:
            while _ASK.get(who) is me:
                now = time.monotonic(); t, why, had = _NO.get(key, (0, "", None)); r = _ON.get(key); full = FULL.search(why)
                if why and now - t < AGAIN and not (full and None not in (card, had) and card >= had + MORE):
                    if full: return {"busy": True}
                    raise RuntimeError(why)
                if not r and not cmd: return None   # it has ended
                if not r:
                    old = min(_ON.values(), key=lambda x: x.at) if _ON and (len(_ON) >= MOST or not _room(cmd)) else None
                    if old and not old.busy(): old.end(); old = None
                    if not old and _room(cmd): _NO.pop(key, None); r = _ON[key] = _Run(key, cmd, still, card); cmd = None
                if r:
                    r.at = now; j = r.jobs.get(who)
                    if not j or j.view != view or j is not r.job and max(j.got, default=0) < step:   # not drawn yet, or another page's came between
                        j = None if r.busy() and r.job.who != who else r.give(who, view)   # another page's picture is finished first
                    if j:
                        j.at = now; best = max(j.got, default=0)
                        if best >= step: return {"f": j.got[best], "more": best < len(STEPS)}
                        if FULL.search(j.bad): r.end(); _NO[key] = now, j.bad, r.card; continue   # what it holds of the card is given back
                        if j.bad: del r.jobs[who]; raise RuntimeError(j.bad)   # said once: the next question tries that view again
                        if now - j.since > STUCK: r.end(); _NO[key] = now, "the ray tracer is stuck", None; continue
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


_KEPT = re.compile(r'\(file\s+\(name\s+(?:"((?:[^"\\]|\\.)*)"|([^\s()"]+))\s*\)\s*\(type\s+\w+\s*\)\s*\(data\s+\|([^|]*)\|')
def _inside(t):
    """What the board T carries inside it, as a question: (a model's name, where it is named) -> its data as the board has it, its part's own before the board's, or None."""
    spans = []
    for p in B._PART.finditer(t):
        if not spans or p.start() >= spans[-1][1]: spans.append((p.start(), B.close(t, p.start())))
    part = lambda i: next((a for a, z in spans if a <= i < z), None); kept = {}
    for m in _KEPT.finditer(t): kept.setdefault((part(m.start()), B.name_of(m)), m[3])
    return lambda name, i: kept.get((part(i), name)) or kept.get((None, name))


def _unpack(data):
    try: from compression import zstd
    except ImportError: raise RuntimeError("a part's 3D model is kept inside the board file") from None   # Python before 3.14 has nothing to unpack it with
    d = zstd.ZstdDecompressor()
    try: b = d.decompress(base64.b64decode(data), BIG)
    except (ValueError, zstd.ZstdError): b = b""
    if not b or not d.eof: raise RuntimeError("a part's 3D model inside the board file can't be read")
    return b


def copy(board, models, missing, work):
    """The board as krbr is to read it, in WORK: each part's 3D model by its full path, without those that are hidden or not there. A WRL gets a folder of its own: krbr takes
    a STEP that lies beside it, which often has another origin, and the part would float or sink. One the board carries inside it is written out. MISSING names the files KiCad
    didn't find either. RuntimeError when one more can't be found: its part would go from the picture as it fades in."""
    t = board.read_text(encoding="utf-8", errors="replace"); out, at, lost, own = [], 0, set(), {}; kept = _inside(t) if "kicad-embed:" in t else None
    def alone(what, name, put):
        if what not in own:
            d = work / "models" / str(len(own)); d.mkdir(parents=True); own[what] = d / name; put(own[what])
        return own[what]
    for m in B._MODEL.finditer(t):
        if m.start() < at: continue
        name = B.name_of(m); end = B.close(t, m.start()); hidden = B._HIDDEN.match(t, m.end(), end); f = None
        if hidden: pass
        elif name.startswith("kicad-embed:"):
            data = kept(B.last(name), m.start())
            if data: f = alone(data, "model" + Path(B.last(name)).suffix.lower(), lambda p: p.write_bytes(_unpack(data)))
        else:
            f = B.file(name, board, models)
            if f and f.suffix.lower() in (".wrl", ".wrz"): f = alone(f, f.name, lambda p: shutil.copyfile(f, p))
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
