"""Takes other people and TVs out of the mic's sound during an ordinary call, on this machine's processor. Used by talk.Ear.

The model is VoxLock (huggingface.co/arbazsiddiqui/voxlock, Apache 2.0): given 3 s of somebody's voice it keeps that voice in a live stream and
takes the other voices out. Stream below is its own streaming code, cut down to what a call needs.

Clean is one call's cleaned copy of the mic, a step behind the mic itself. With a poor 3 s, or in loud noise, the model takes the person out too.
So the usual copy stays the one that counts, and pick() says for each look at a turn which of the two to write down:
 - "clean" when the person is still whole in the cleaned copy;
 - "other" when nearly all of the sound was taken out and neither copy sounds like the person;
 - "raw" in every other case: the turn is handled as if this file weren't here.

With a person or a TV close by, neither copy will do: the mic has the other's words in it, the cleaned copy has holes. beside() notices, and from then
on the turn is written down word by word from both, and mine() keeps the words that were said in the person's voice (talk.Ear.among).

Checked on the person's own saved recordings with other voices mixed in; the numbers are in README, "Other voices"."""
import os, re, threading, time
from pathlib import Path

MOD = Path(__file__).resolve().parent
DIR, REPO, REVISION = "voxlock", "arbazsiddiqui/voxlock", "2413b292bc2c337bfc19a9802aaf3e011e68e9c4"
FILES = {"enroll.onnx": "onnx/v2/enroll.onnx", "chunk.onnx": "onnx/v2/chunk_int8.onnx"}
SAMPLE = Path(os.environ.get("PHONE_VOICE_SAMPLE", Path.home() / ".hive/voice-sample.npy"))   # the 3 s a call starts with: from the last call that had good ones
THREADS = int(os.environ.get("PHONE_ISO_THREADS", "2"))
SR, STEP, HOP, NFFT, PAD, GAIN = 16000, 512, 128, 512, 256, -0.5
KEEP = 75 * SR          # of the call that stays at hand: more than the longest turn
WARM = 15 * SR          # a new sample first hears this much of the call: one that starts in the middle of a sentence can take the person for the background
PATIENT = 4.0           # s at most that this waits for the answer they are owed (busy)
LATE = 3.0              # s behind the mic: the machine is too busy, do without for a while
WHOLE, GONE = -5.0, -8.0            # dB of the person's sound that may be missing; dB missing of all speech when it was somebody else
SURE, NOT_RAW, NOT_CLEAN = 0.35, 0.33, 0.30   # voice scores: them in the cleaned copy; below both of the others: not them
TOOK, FOUR = 0.3, 0.25              # s of clear speech that isn't them and of which less than a quarter is left in the cleaned copy: somebody is close by
WIN, GRID = SR * 6 // 5, SR // 5    # whose word is it: 1.2 s of sound around it, looked at in steps of 0.2 s
WORD, STEEP, SWITCH, LOUDER = 0.28, 10.0, 2.0, 4.0   # the voice score from which a word counts as theirs; how fast that gets surer; what it costs to go from one voice to the other
LEVEL, LIFT, BELOW = 0.015, 0.06, 4.0   # each dB louder or quieter than 4 dB under their usual level moves that score by this, by 0.06 at most
MAYBE = 0.10          # a word after theirs with less than that is surely somebody else's
KNEW = 0.33           # and the one from which it stays theirs, whatever a later look at the same sound finds
OTHER = 0.2   # a word scored under this is surely somebody else's
_lock, _m = threading.Lock(), {}


def load():
    """The two halves of the model, once per service. None when they aren't there: calls then go on without."""
    with _lock:
        if "vl" not in _m:
            _m["vl"] = None; d = MOD / "models" / DIR
            if all((d / f).exists() for f in FILES) and os.environ.get("PHONE_ISOLATE", "1") != "0":
                try:
                    import onnxruntime as ort
                    o = ort.SessionOptions(); o.intra_op_num_threads = THREADS; o.inter_op_num_threads = 1
                    o.add_session_config_entry("session.intra_op.allow_spinning", "0")
                    _m["vl"] = tuple(ort.InferenceSession(str(d / f), o, providers=["CPUExecutionProvider"]) for f in FILES)
                except Exception as e: print(f"phone: the model that takes other voices out did not load: {type(e).__name__}: {e}", flush=True)
        return _m["vl"]


class Stream:
    """Sound in, the same sound with one voice in it out, 24 ms behind. From voxlock 1.4.0, core.py (Apache 2.0), without its file and flush code."""
    def __init__(self, vl, sample):
        import numpy as np
        self.np, self.net = np, vl[1]
        self.voice = dict(zip(("enroll_n", "k", "v"), vl[0].run(None, {"enroll": sample[None].astype(np.float32)})))
        self.h = np.zeros(next(i.shape for i in self.net.get_inputs() if i.name == "h"), np.float32); self.c = np.zeros_like(self.h)
        self.head, self.buf, self.drop = np.zeros(0, np.float32), None, PAD
        self.ola = np.zeros(NFFT, np.float32); self.env = np.zeros(NFFT, np.float32)
        self.win = (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(NFFT) / NFFT)).astype(np.float32) ** 2

    def push(self, a, most=40):
        np = self.np; out = [np.zeros(0, np.float32)]
        if self.buf is None:
            self.head = np.concatenate([self.head, a])
            if len(self.head) <= PAD: return out[0]
            self.buf = np.concatenate([self.head[1:PAD + 1][::-1], self.head])
        else: self.buf = np.concatenate([self.buf, a])
        while len(self.buf) >= NFFT:
            k = min(most, 1 + (len(self.buf) - NFFT) // HOP)
            fr, self.h, self.c = self.net.run(None, {"wav": self.buf[None, :(k - 1) * HOP + NFFT], **self.voice, "h": self.h, "c": self.c})
            z = np.zeros(k * HOP, np.float32); ola, env = np.concatenate([self.ola, z]), np.concatenate([self.env, z])
            for j in range(k): ola[j * HOP:j * HOP + NFFT] += fr[0, j]; env[j * HOP:j * HOP + NFFT] += self.win
            n = k * HOP; y = ola[:n] / np.where(env[:n] > 1e-11, env[:n], 1.0)
            self.ola, self.env, self.buf = ola[n:], env[n:], self.buf[n:]
            cut = min(self.drop, n); self.drop -= cut; out.append((y[cut:] * GAIN).astype(np.float32))
        return np.concatenate(out)


class Clean:
    """The cleaned copy of one call. Places are samples of the call, as in talk.Ear."""
    def __init__(self, vad, sample=None, say=print, busy=lambda: False):
        """vad() makes a speech finder (talk.Vad). Without a sample there is nothing until the call itself gives one: take().
        busy(): is the person waiting for the first words of an answer? A new stream hears the last of the call after that, so the two don't share the processor."""
        import numpy as np
        self.np, self.vad, self.say, self.busy, self.vl, self.cv = np, vad, say, busy, load(), threading.Condition()
        self.raw = np.zeros(0, np.float32); self.base = self.have = 0                      # the mic: raw[0] is sample `base`, have: up to here
        self.st = self.sample = None; self.pos = 0                                         # the stream, and what it has taken in
        self.out, self.at = np.zeros(0, np.float32), 0                                     # the cleaned copy: out[0] is sample `at`
        self.ps, self.pat, self.finder = [], 0, None                                       # speech in it, one value per step of 512; ps[0] is step `pat`
        self.warming = self.closed = False; self.tries = 0; self.late = False; self.off_at = None; self.best = 0.0; self.wish = self.next = None   # the newest sample; one that waits its turn
        if self.vl:
            threading.Thread(target=self.loop, daemon=True).start()
            if sample is not None: self.take(sample)

    def on(self): return self.st is not None

    def feed(self, at, a):
        """The next bit of the mic, right after the last one unless `at` says the call jumped."""
        if not self.vl or self.closed: return
        np = self.np
        with self.cv:
            if at != self.have:
                self.raw, self.base = np.zeros(0, np.float32), at
                self.out, self.at, self.pos = np.zeros(0, np.float32), at, at; self.ps, self.pat, self.finder = [], -(-at // STEP), None
                if self.st: self.st = Stream(self.vl, self.sample)
            self.raw = np.concatenate([self.raw, a]); self.have = at + len(a)
            if len(self.raw) > KEEP + 5 * SR: self.raw = self.raw[-KEEP:]; self.base = self.have - KEEP
            self.cv.notify_all()

    def close(self):
        with self.cv: self.closed = True; self.cv.notify_all()

    def take(self, sample):
        """Work with this voice from now on: a new stream hears the last of the call first, then takes over."""
        with self.cv:
            if not self.vl or self.closed: return
            self.wish = sample
            if self.warming: self.next = sample; return   # after this one
            self.warming = True; threading.Thread(target=self.warm, args=(sample,), daemon=True).start()

    def swap(self, at, a):
        """The sound since sample `at` was another copy of the same moments: a. Nothing is cleaned until a new stream has heard that one."""
        with self.cv:
            if at + len(a) != self.have: return
            k = at - self.base; self.raw = self.np.concatenate([self.raw[:max(0, k)], a[max(0, -k):]])
            if self.wish is None: return
            self.st, self.off_at = None, time.time(); self.take(self.wish)

    def mic(self, i, j):
        """What get(i, j) was cleaned from."""
        with self.cv: return self.raw[i - self.base:j - self.base].copy()

    def warm(self, sample):
        np = self.np; end = time.time() + PATIENT
        def wait():
            while self.busy() and time.time() < end and not self.closed: time.sleep(0.02)
        try:
            wait(); st = Stream(self.vl, sample)
            with self.cv: pos = start = max(self.base, self.have - WARM)
            out = []
            while not self.closed:
                with self.cv:
                    if self.base > pos or self.have < pos: return   # the call jumped meanwhile
                    a = self.raw[pos - self.base:]
                    if len(a) < 0.3 * SR:
                        y = np.concatenate(out) if out else np.zeros(0, np.float32)
                        self.st, self.sample, self.pos, self.off_at = st, sample, pos, None
                        cut = -start % STEP; old = self.out[:max(0, start - self.at)] if self.at <= start <= self.at + len(self.out) else None
                        if old is None: self.out, self.at = y[cut:], start + cut; self.ps, self.pat = [], self.at // STEP
                        else: self.out = np.concatenate([old, y]); self.ps = self.ps[:max(0, start // STEP - self.pat)]
                        self.finder = self.vad(); self.find(); self.cv.notify_all(); return
                wait(); a = a[:SR]; out.append(st.push(a)); pos += len(a)
        except Exception as e: self.say(f"cleaned copy of the mic: {type(e).__name__}: {e}")
        finally:
            with self.cv:
                self.warming = False; again, self.next = self.next, None
                if again is not None: self.take(again)

    def find(self):
        """Where there is speech in what is cleaned so far."""
        i = (self.pat + len(self.ps)) * STEP - self.at; n = (len(self.out) - i) // STEP
        if n > 0: self.ps.extend(float(p) for p in self.finder(self.out[i:i + n * STEP]))

    def loop(self):
        np = self.np
        while not self.closed:
            with self.cv:
                if not self.st or self.have - self.pos < STEP: self.cv.wait(0.5)
                if self.off_at and time.time() - self.off_at > 20 and self.tries < 3 and self.sample is not None: self.tries += 1; self.off_at = None; self.take(self.sample)
                st, pos = self.st, self.pos
                if not st or self.have <= pos: continue
                late, self.late = self.late, self.have - pos > LATE * SR   # one hold-up it can catch up with; still behind after that: it is too slow
                if self.late and (late or self.have - pos > 4 * LATE * SR): self.st, self.off_at = None, time.time(); self.say(f"cleaned copy of the mic: {(self.have - pos) / SR:.1f}s behind, going on without it"); continue
                a = self.raw[pos - self.base:]
            try: y = st.push(a)
            except Exception as e:
                self.say(f"cleaned copy of the mic: {type(e).__name__}: {e}")
                with self.cv: self.st = None
                continue
            with self.cv:
                if self.st is not st or self.pos != pos: continue   # another sample took over meanwhile
                self.pos = pos + len(a); self.out = np.concatenate([self.out, y])
                if self.finder is None: self.finder = self.vad()
                self.find()
                n = (len(self.out) - KEEP) // STEP
                if n > 5 * SR // STEP: self.out = self.out[n * STEP:]; self.at += n * STEP; self.ps = self.ps[n:]; self.pat += n
                self.cv.notify_all()

    def get(self, i, j, wait=0.3, spare=0):
        """The cleaned copy from sample i to j, or None when it isn't there within `wait` seconds. The last `spare` samples may be missing."""
        end = time.time() + wait
        with self.cv:
            while self.st and self.at + len(self.out) < j - spare and time.time() < end and not self.closed: self.cv.wait(max(0.001, end - time.time()))
            if not self.st or i < self.at or self.at + len(self.out) < j - spare: return None
            return self.out[i - self.at:j - self.at].copy()

    def last(self, since, on, off):
        """(the end of the last speech in the cleaned copy after sample `since` or None, how far it was looked at)."""
        with self.cv:
            if not self.st: return None, None
            k = max(0, since // STEP - self.pat); end = None; loud = False
            for n, p in enumerate(self.ps[k:], self.pat + k):
                loud = p >= on or loud and p >= off
                if loud: end = (n + 1) * STEP
            return end, (self.pat + len(self.ps)) * STEP


def _marks(np, pieces, n, bar):
    m = np.zeros(n, bool)
    for i, j, c in pieces:
        if c >= bar(j - i): m[i // STEP:j // STEP] = True
    return m


def pick(np, a, b, v, w, pa, pb, bar):
    """Which copy of a turn to write down. a, b: the mic and its cleaned copy; v, w: their voice checks [(start, end, score)]; pa, pb: how much each
    step of 512 is speech; bar(samples): the score that counts as the person. ("raw" | "clean" | "other", what it went by)."""
    n = min(len(pa), len(pb), len(a) // STEP); lev = lambda x: (x[:n * STEP].reshape(n, STEP) ** 2).sum(1); ea, eb = lev(a), lev(b)
    db = lambda m: float(10 * np.log10((eb[m].sum() + 1e-9) / (ea[m].sum() + 1e-9))) if m.any() else None
    on = np.asarray(pa[:n]) > 0.5; best = lambda v: max((c for i, j, c in v if j - i > 0.5 * SR), default=-1.0)
    kept, whole = db(_marks(np, v, n, bar) & on), db(_marks(np, w, n, lambda _: NOT_CLEAN) & (np.asarray(pb[:n]) > 0.5))
    gone, raw, clean = db(on) or 0.0, best(v), best(w)
    got = dict(kept=kept, whole=whole, gone=gone, raw=raw, clean=clean)
    if kept is not None and kept > WHOLE or kept is None and clean >= SURE and whole is not None and whole > WHOLE: return "clean", got
    if gone < GONE and raw < NOT_RAW and clean < NOT_CLEAN: return "other", got
    return "raw", got


def beside(np, m, b, pm, score):
    """Is somebody else talking close by? m, b: the mic and its cleaned copy; pm: how much each step of the mic is speech; score(samples): how much the mic
    sounds like the person around each of those. The cleaning also takes the person out when they are far from the mic: that still sounds like them."""
    n = min(len(pm), len(b) // STEP); lev = lambda x: (x[:n * STEP].reshape(n, STEP) ** 2).sum(1)
    k = np.flatnonzero((np.asarray(pm[:n]) > 0.5) & (lev(b) < FOUR * lev(m))); need = TOOK * SR / STEP
    return len(k) >= need and sum(x < 0.2 for x in score([(j + 0.5) * STEP for j in k])) >= need


def mine(said):
    """The person's own words out of [(word, start, end, voice score)], times in seconds. One word is too short to tell whose it is, so the whole row is
    split at once, where the voice changes: that costs something, and less when there is a silence between two words."""
    if not said: return []
    a = b = 0.0; back = []   # the best row so far that ends with them, with somebody else; for each word: where that came from
    for q, (_, i, j, c, *_) in enumerate(said):
        x = max(-3.0, min(3.0, STEEP * (c - WORD))); cost = SWITCH * max(0.2, 1 - (i - said[q - 1][2])) if q else 0
        back.append((a >= b - cost, b >= a - cost)); a, b = max(a, b - cost) + x, max(b, a - cost) - x
    out, own = [], a >= b
    for w, (stay, other) in zip(reversed(said), reversed(back)):
        if own: out.append(w)
        own = stay if own else not other
    return out[::-1]


def loud(np, m, said):
    """How loud each word is in the mic m, in dB: its loudest third, so the edges of a word, which are only known roughly, don't count."""
    out = []
    for _, i, j, *_ in said:
        x = m[max(0, int(i * SR) - STEP):int(j * SR) + 2 * STEP]; x = x[:len(x) // STEP * STEP].reshape(-1, STEP)
        e = np.sort((x ** 2).mean(1)) if len(x) else np.zeros(1); out.append(10 * np.log10(float(e[-max(1, len(e) // 3):].mean()) + 1e-10))
    return out


def nearest(np, said, own, lev):
    """own, or the louder words instead when those kept are clearly the quieter ones: nobody is louder at the person's mic than they are, unless that voice
    is surely not theirs. Somebody who sounds a little like them can score higher for a moment. lev: loud() of said."""
    k = {id(w) for w in own}; a = [l for w, l in zip(said, lev) if id(w) in k]; b = [(w, l) for w, l in zip(said, lev) if id(w) not in k]
    if len(a) < 1 or len(b) < 3: return own
    m = float(np.median(a)); up = [w for w, l in b if l >= m + LOUDER]
    return up if len(up) >= max(3, len(b) / 2) and float(np.mean([w[3] for w in up])) >= 0.2 else own


def theirs(np, said, lev):
    """The person's own words out of said, by voice and, once two or more are surely theirs, also by how loud they usually are: in the middle of a sentence with
    somebody else in the same second and a half the voice alone can't tell."""
    own = nearest(np, said, mine(said), lev); k = {id(w) for w in own}; a = [l for w, l in zip(said, lev) if id(w) in k and w[3] >= SURE]
    if len(a) < 2: return own
    m = float(np.median(a)) - BELOW; up = [(*w[:3], w[3] + min(LIFT, max(-LIFT, LEVEL * (l - m)))) for w, l in zip(said, lev)]
    k = {id(w) for w in nearest(np, up, mine(up), lev)}
    return [w for w, u in zip(said, up) if id(u) in k]


def maybe(np, said, own, lev, end):
    """When the last word after end is over that could be theirs too: about as loud, in a voice that isn't clearly somebody else's. 0: none.
    Sound that isn't written down yet counts as a word."""
    k = {id(w) for w in own}; a = [l for w, l in zip(said, lev) if id(w) in k]
    return max((w[2] for w, l in zip(said, lev) if w[1] >= end - 0.1 and w[3] >= MAYBE and l >= np.median(a) - BELOW), default=0) if a else 0


def fuller(clean, mic):
    """Their words in the cleaned copy, unless the mic has two or more where that has nothing: the cleaning took some out."""
    return mic if sum(all(w[1] >= y[2] + 0.2 or y[1] - 0.2 >= w[2] for y in clean) for w in mic) >= 2 else clean


def still(before, own, heard=()):
    """own, and the words that an earlier look at the same sound was sure of and this one has nothing for: with more of somebody else in it, a look can
    miss what an earlier one had. heard: all that this look wrote down. A word after their last one that it has too, in the same copy (w[4]), and that is
    surely somebody else's by now, is gone; and with nothing of theirs left in it, so are one to three words that it has too. Times count from the same moment."""
    bare = lambda w: re.sub(r"\W", "", w[0]).lower(); same = lambda w, l: [y for y in l if bare(y) == bare(w) and abs(y[1] + y[2] - w[1] - w[2]) < 1.2]
    again = lambda w: same(w, heard); clear = lambda w, gap: all(w[1] >= y[2] + gap or y[1] - gap >= w[2] for y in own)
    more = [w for w in before if any(y[3] >= KNEW and y[1] - 0.5 <= w[2] and w[1] <= y[2] + 0.5 for y in before)]
    # Right beside one of own it is mostly that same word, its times a little off. Not when the word next to it is missing too: then it's the edge of a hole.
    hole = [w for w in more if clear(w, 0.2)]
    more = [w for w in more if w in hole or clear(w, -0.01) and not same(w, own) and any(w[1] - 0.2 < y[2] and y[1] < w[2] + 0.2 for y in hole)]
    if own: more = [w for w in more if w[1] < own[-1][2] - 0.01 or not any(y[4:] == w[4:] and y[3] < OTHER for y in again(w))]
    elif len(more) <= 3: more = [w for w in more if not again(w)]
    all_ = sorted(own + more, key=lambda w: w[1]) if own or len(more) > 1 else []
    return [] if len(all_) > 2 and max(w[3] for w in all_) < KNEW else all_   # several words and not one that is surely theirs: a voice a bit like theirs


def sample(np, a, v, b=None, sure=0.40, secs=3.0):
    """3 s of the person alone out of a turn, or None: only stretches that are surely them, well above the background, and (b: the cleaned copy)
    with nobody else in them."""
    n = int(secs * SR); own = [(i, j) for i, j, c in v if c >= sure and j - i >= 1.2 * SR]
    if sum(j - i for i, j in own) < n: return None
    x = np.concatenate([a[i:j] for i, j in own]); y = None if b is None else np.concatenate([b[i:j] for i, j in own])
    e = (x[:len(x) // 160 * 160].reshape(-1, 160) ** 2).mean(1); k = int(np.convolve(e, np.ones(n // 160), "valid").argmax()) * 160
    x = x[k:k + n]; f = np.sort((x.reshape(-1, 160) ** 2).mean(1)); lo, hi = f[:len(f) // 10].mean(), f[-len(f) // 5:].mean()
    if len(x) < n or hi < 1e-5 or 10 * np.log10(hi / (lo + 1e-10)) < 18: return None
    if y is not None and 10 * np.log10(((y[k:k + n] ** 2).sum() + 1e-9) / ((x ** 2).sum() + 1e-9)) < -1.5: return None
    return x.astype(np.float32)


def saved():
    """The sample a call starts with, or None."""
    import numpy as np
    try: s = np.load(SAMPLE, allow_pickle=False); return s.astype(np.float32) if s.shape == (3 * SR,) and np.isfinite(s).all() else None
    except Exception: return None


def save(s):
    """Kept on this machine only, for this account only."""
    import numpy as np
    SAMPLE.parent.mkdir(parents=True, exist_ok=True); p = SAMPLE.with_name(SAMPLE.name + ".part")
    with open(os.open(p, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "wb") as f: np.save(f, s)
    p.replace(SAMPLE)
