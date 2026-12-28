"""Live talk on a call: Ear hears the person as they speak, Mouth speaks the agent's lines. Used by ordinary calls from the page (phone.py);
study calls and the phone line still send whole turns. Everything here runs on this machine's processor: no sound leaves it.

The page streams its mic in small pieces (POST /call/ID/mic). For every call an Ear:
 - finds speech in 32 ms steps (Silero, the model inside faster-whisper);
 - writes the words down while they are being said (Parakeet), so they are ready when the person stops;
 - decides when they are done: a short quiet after a whole sentence, a longer one after "and" or "the". If they go on after all, the agent
   hasn't said anything yet or stops, and both parts count (a model that judges the ending, smart-turn v3.2, was no help on their recordings);
 - hands the words to the agent as soon as they are written down, before that quiet is over (guess): its answer is ready when the turn ends,
   and nobody hears it if the person goes on;
 - checks whose voice it is (speaker.py), per turn: a turn counts when any good stretch of it is the person. It never mutes pieces of
   their own sentence, which is what lost their words before;
 - when they talk over the agent: turns the voice down at once, and stops it only for real words in their voice. After a cough, a noise,
   an "mm-hmm" or someone else's voice the agent carries on;
 - doesn't wait for a TV or someone else who goes on talking: the turn ends where the person's own voice did;
 - on a desktop Chrome gets a second, plain copy of the mic, without the browser's echo remover. The remover takes the person's words away too
   when the agent has just begun to speak. The plain copy counts only while the agent's voice isn't in it (headphones): see Ear.check."""
import os, re, threading, time
import isolate
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

MOD = Path(__file__).resolve().parent
SR, HOP = 16000, 512                 # one step of the speech finder: 32 ms
ON, OFF = 0.5, 0.35                  # speech starts above ON, goes on above OFF
PRE = int(0.35 * SR)                 # kept from before the first loud step, or the first consonant is lost
GUESSES = 3       # wrong early starts in one turn; after that the agent waits for the end
READY = 0.2                          # s of quiet after which the words are written down for good
EARLY = 0.8                          # s between looks at the words while they talk
FIX = 12.0                           # s: a longer turn is written down in parts at its pauses, or the last part would take seconds
LONG = 60.0                          # s without one pause: write down what there is
GONE = 3.0                           # s without any sound from the page while they talk: the page is gone or muted, take what there is
THREADS = int(os.environ.get("PHONE_TALK_THREADS", "6"))
ASR, ASR_REPO = "parakeet-tdt-0.6b-v2-int8", "istupakov/parakeet-tdt-0.6b-v2-onnx"
ASR_FILES = ["config.json", "vocab.txt", "nemo128.onnx", "encoder-model.int8.onnx", "decoder_joint-model.int8.onnx"]
HI, LO = float(os.environ.get("PHONE_TALK_THR", "0.25")), float(os.environ.get("PHONE_TALK_THR_SHORT", "0.15"))   # voice check, see README "Whose voice"
ECHO, ECHO_ALONG = 17.0, 0.13       # the agent's line is in the plain copy of the mic (comes_back): it stands out this much at one delay, and at that delay fits in most moments of the line.
                                    # The first alone says yes to a person who only starts to talk (107 of 336 made-up calls; with both 1), who then loses the start of the sentence
PLAIN = 10.0                         # s of the agent's voice after which the plain copy isn't needed any more: the echo remover has settled
SURE = 0.40                          # a match this good teaches the call how the person sounds today
HANG = set("a an the and or but so because if to of from with by as my your their our i i'm than um uh er plus into".split())   # nobody ends on these
SOFT = set("when that which who for in on at is are was were am be it's his her this these those then like hmm well maybe also about can could would should will do does did not".split())   # some do
NODS = set("mm mhm mmhm hm hmm uh huh um ah oh yeah yep yes ok okay right sure cool nice great good alright mm-hmm uh-huh got it i see".split())
STOP = set("stop wait no hold hang sorry actually hey pause enough".split())


def words(t): return re.findall(r"[a-z0-9]+(?:['-][a-z0-9]+)*", (t or "").lower().replace("’", "'"))


def nod(t):
    """An "mm-hmm" or "yeah, okay" that someone says while listening: not a turn when it lands on the agent's sentence."""
    w = words(t); return len(w) <= 4 and all(x in NODS for x in w)


def echo(t, said):
    """The agent's own line coming back through the mic: most of what was heard is in the lines just spoken, in order."""
    w = words(t); s = words(" ".join(said))
    if len(w) < 2 or not s: return False
    i = hit = 0
    for x in w:
        try: i = s.index(x, i) + 1; hit += 1
        except ValueError: pass
    return hit >= 0.7 * len(w)


def comes_back(line, a):
    """The sound of a line in a piece of the mic (both 16 kHz): how clearly it stands out at whichever delay fits best, against what chance gives,
    and how well it fits there from moment to moment (0 to 1): two people's first words can match once, an echo goes on matching."""
    import numpy as np
    n = 1 << int(np.ceil(np.log2(len(line) + len(a)))); f = np.fft.rfftfreq(n, 1 / SR)
    x = np.fft.rfft(a, n) * np.conj(np.fft.rfft(line, n)); x[(f < 200) | (f > 5000)] = 0
    c = np.abs(np.fft.irfft(x / (np.abs(x) + 1e-12), n)); k = int(c.argmax()); how = float(c[k] / (c.std() + 1e-12))
    if k >= n // 2: k -= n
    i, j = max(0, -k), min(len(line), len(a) - k); W, H = 512, 256; m = (j - i - W) // H + 1
    if m < 8: return how, 0.0
    at = np.arange(W)[None] + H * np.arange(m)[:, None]; w = np.hanning(W); f = np.fft.rfftfreq(W, 1 / SR); band = (f >= 200) & (f <= 5000)
    X, Y = (np.fft.rfft(z[at] * w)[:, band] for z in (line[i:j], a[i + k:j + k]))
    e = (np.abs(X) ** 2).sum(1); X, Y = X[e > e.max() * 1e-3], Y[e > e.max() * 1e-3]
    if len(X) < 8: return how, 0.0
    c = X.conj() * Y; return how, float(np.median(np.abs((c / (np.abs(c) + 1e-9)).mean(1))))


def pause(text):
    """Seconds of quiet before the turn counts as over. Too early is cheap: when they go on, the answer is dropped and both parts count."""
    w = words(text)
    if w and w[-1] in HANG and not re.search(r"[?!]\s*$", text): return 1.7
    ends = re.search(r"[.?!]\s*$", text)
    if w and w[-1] in SOFT and len(w) > 2: return 0.9 if ends else 1.5   # "tell me where it is."
    if len(w) <= 2: return 0.6   # "yes", "go ahead"
    return 0.7 if ends else 1.1


# models: loaded once per service --------------------------------------------
_lock, _m = threading.Lock(), {}


def _once(name, make):
    with _lock:
        if name not in _m:
            try: _m[name] = make()
            except Exception as e: print(f"phone: talk model {name} did not load: {type(e).__name__}: {e}", flush=True); _m[name] = None
        return _m[name]


def _opts(n):
    import onnxruntime as ort
    o = ort.SessionOptions(); o.intra_op_num_threads = n; o.inter_op_num_threads = 1
    o.add_session_config_entry("session.intra_op.allow_spinning", "0"); return o


def _asr():
    import onnx_asr
    return onnx_asr.load_model("nemo-parakeet-tdt-0.6b-v2", MOD / "models" / ASR, quantization="int8", sess_options=_opts(THREADS), providers=["CPUExecutionProvider"])


def _vad():
    from faster_whisper.vad import get_vad_model
    return get_vad_model()


def load():
    """Everything a call needs, ready before the first one. False when the words model isn't there (then calls send whole turns, as before)."""
    ok = _once("asr", _asr) is not None and _once("vad", _vad) is not None
    if ok:
        import numpy as np
        transcribe(np.zeros(SR, np.float32) + 1e-4)
    return ok


def ready(): return _m.get("asr") is not None and _m.get("vad") is not None


def transcribe(a):
    """The words in a float32 16 kHz clip."""
    import numpy as np
    pk = float(np.abs(a).max()) if len(a) else 0.0
    if pk < 1e-4 or len(a) < 0.2 * SR: return ""
    return (_once("asr", _asr).recognize(a * min(20.0, 0.5 / pk), sample_rate=SR) or "").strip()


class Vad:
    """The speech finder, fed piece by piece."""
    def __init__(self):
        import numpy as np
        self.s = _once("vad", _vad).session
        self.h = np.zeros((1, 1, 128), np.float32); self.c = self.h.copy(); self.tail = np.zeros(64, np.float32)

    def __call__(self, a):
        """a: whole steps of 512 samples; one probability per step."""
        import numpy as np
        x = np.concatenate([self.tail, a]); n = len(a) // HOP
        rows = np.stack([x[i * HOP:i * HOP + 64 + HOP] for i in range(n)]).astype(np.float32); self.tail = x[-64:]
        out, self.h, self.c = self.s.run(None, {"input": rows, "h": self.h, "c": self.c})
        return np.asarray(out).reshape(-1)[:n]


class Voice:
    """Whose voice it is, during one call: the enrolled voice, and how it sounds on this mic once a turn matched well."""
    def __init__(self, ref):
        self.ref, self.today, self.n, self.misses, self.open = ref, None, 0, 0, ref is None

    def look(self, a):
        """[(start, end, how much it sounds like them)] per stretch of speech."""
        if self.ref is None: return []   # no enrolled voice, or no speaker.py (a release has none)
        import speaker
        try:
            v = speaker.voices(a, self.ref)
            if self.today is not None and v:
                w = speaker.voices(a, self.today, [(i, j) for i, j, _ in v])
                v = [(i, j, max(c, d - 0.1)) for (i, j, c), (_, _, d) in zip(v, w)]
            return v
        except Exception as e: print(f"phone: voice check failed, letting it through: {e}", flush=True); return []

    @staticmethod
    def bar(s): return LO if s <= 1.5 else HI if s >= 3 else LO + (HI - LO) * (s - 1.5) / 1.5

    def theirs(self, v): return self.open or not v or any(c >= self.bar((j - i) / SR) for i, j, c in v)

    def split(self, v):
        """(where their last stretch ends or None, seconds of clearly someone else after it)"""
        end = max((j for i, j, c in v if c >= self.bar((j - i) / SR)), default=None)
        return end, sum(j - i for i, j, c in v if i >= (end or 0) and c < 0.5 * self.bar((j - i) / SR)) / SR

    def others(self, v):
        """Stretches that are clearly somebody else, in a turn that has the person in it too."""
        if self.open or not v or max(c for *_, c in v) < 0.35: return []
        return [(i, j) for i, j, c in v if j - i >= 0.8 * SR and c < 0.5 * self.bar((j - i) / SR)]

    def learn(self, a, v, took, counts=1):
        """After a turn. Two real turns in a row that didn't match, with none before that did: the check is wrong about today's mic, so it stands aside.
        counts: how much of a miss this one is."""
        if self.ref is None: return
        import numpy as np, speaker
        best = max((c for i, j, c in v if j - i >= 1.2 * SR), default=0)
        if best >= SURE:
            e = speaker.embed(np.concatenate([a[i:j] for i, j, c in v if c >= SURE and j - i >= 1.2 * SR]))
            if e is not None:
                t = e if self.today is None else self.today * self.n + e; self.today = t / np.linalg.norm(t); self.n += 1
            self.open = False
        if took: self.misses = 0
        elif counts:
            self.misses += counts
            if self.misses >= 2 and not self.n: self.open = True


class Seg:
    """The turn being said."""
    def __init__(self, start, last):
        self.start, self.first, self.last, self.voiced = start, start, last, 0
        self.over = False        # it began while the agent was speaking
        self.fixed, self.seen = [], []   # parts already written down for good; their voice check
        self.text, self.at = None, 0     # the last look at the words, and the sample it reached
        self.v, self.clip = [], None
        self.asked = self.asked_final = self.final = 0   # samples: the last look, the last look for good, and the last one of those that is back
        self.n = self.took = 0           # looks started; the newest one taken in (an older one that comes back later is dropped)
        self.ducked = self.cut = False
        self.match = None                # is it the person's voice: None until a check
        self.stop = None                 # their own voice ended here, and someone else talks on
        self.guess, self.told = 0, None  # the agent has these words already, up to this sample; 0: not, or they went on
        self.wrong = 0                   # how often they went on
        self.eased = False               # not their voice after all: the agent's voice is back up
        self.plain = False               # taken from the plain copy of the mic
        self.used, self.rv, self.cl = "raw", [], None   # the last look: which copy it went by (isolate.pick); the voice check of the usual copy; the cleaned one
        self.asked_end = 0               # the end of their voice in the cleaned copy that was already looked into
        self.clean = start               # where the usual copy had speech too; None: not so far


class Ear:
    def __init__(self, call, ref=None, asr=None):
        import numpy as np
        self.np, self.call, self.voice = np, call, Voice(ref)
        self.asr = asr or transcribe
        self.vad = Vad(); self.buf = np.zeros(0, np.float32); self.base = 0   # buf[0] is sample `base` of the call
        self.iso = None                                                       # the copy with the other voices taken out; needs to know whose voice stays
        if ref is not None and isolate.load(): self.iso = isolate.Clean(Vad, isolate.saved(), say=lambda t: print(f"phone: call {call.id} {t}", flush=True))
        self.have = 0; self.seen = 0; self.run = 0                            # samples received; steps looked at; loud steps in a row
        self.new, self.cv = deque(), threading.Condition()
        self.seg, self.play, self.got_at, self.flush = None, 0.0, time.time(), False
        self.pool = ThreadPoolExecutor(2, thread_name_prefix=f"ear-{call.id}"); self.busy = 0
        self.closed = False; self.log = []
        self.pieces, self.peak, self.speech = 0, 0.0, 0                       # for came_in(): pieces received, the loudest sample, steps with a voice in them
        self.loud = deque(maxlen=12 * SR // HOP)                              # the last 12 s: which steps had a voice in them
        self.plain = self.pvad = None                                         # the plain copy of the mic, always as long as buf, and its own speech finder
        self.want, self.echoes, self.checked = True, None, 0                  # is it still of use; is the agent's voice in it (None: not known yet)
        self.talked, self.talk_from, self.talk_to = 0, 0, -SR                 # samples in which the agent's voice played; the last stretch of that
        self.pfrom, self.plast, self.ploud, self.prun, self.psure = None, 0, 0, 0, False   # steps: the speech in the plain copy, whether or not it counts
        threading.Thread(target=self.loop, daemon=True).start()

    # from the page ---------------------------------------------------------
    def feed(self, at, pcm, play=0.0, end=False, plain=None):
        """at: the first sample's place in the call's sound. A piece sent twice (the network was slow) counts once. plain: the same moments
        without the echo remover, when the page has them."""
        a, p = (None if x is None else self.np.frombuffer(x[:len(x) // 2 * 2], "<i2").astype(self.np.float32) / 32768 for x in (pcm, plain))
        if p is not None and len(p) != len(a): p = None
        with self.cv:
            self.pieces += 1
            if at < self.have: k = self.have - at; a = a[k:]; p = p if p is None else p[k:]; at = self.have
            if len(a):
                self.peak = max(self.peak, float(abs(a).max()))
                self.new.append((at, a, p)); self.have = at + len(a)
                if p is not None and play > 0.05 and play != self.play:   # its voice moves on: a line that waits to be played isn't heard yet
                    if at - self.talk_to > SR: self.talk_from = at
                    self.talk_to = self.have; self.talked += len(a)
            self.play = play; self.got_at = time.time()
            if end: self.flush = True
            self.cv.notify_all()
        return self.have

    def close(self):
        with self.cv: self.closed = True; self.cv.notify_all()
        if self.iso: self.iso.close()
        self.pool.shutdown(wait=False)

    def came_in(self):
        """One line on the sound of the whole call, so a call where nobody was heard can be told apart from one where no sound came."""
        if not self.pieces: return "no sound came from the mic"
        return f"mic {self.have / SR:.1f}s in {self.pieces} pieces, loudest {self.peak:.4f}, {self.speech * HOP / SR:.1f}s with a voice, last piece {time.time() - self.got_at:.1f}s before the end"

    def talking(self):
        """The person is in the middle of a turn (a noise without words isn't one)."""
        s = self.seg
        return bool(s and s.voiced * HOP >= 0.25 * SR and s.match is not False and (s.fixed or s.text is None or words(s.text)))

    def holds(self):
        """The agent waits with its next line. Not for long on a voice nobody has recognised: a TV would keep it silent."""
        s = self.seg
        return bool(s and s.guess) or self.talking() and (s.match or self.voice.open or self.seen * HOP - s.first < 8 * SR)

    def soon(self):
        """The agent has the words and only the end of the turn is awaited: its first line can be made into sound already."""
        s = self.seg; return bool(s and s.guess)

    def agent_talks(self): return self.play > 0.05

    # the loop: one thread per call -------------------------------------------
    def loop(self):
        np = self.np
        while not self.closed and not self.call.ended:
            with self.cv:
                if not self.new: self.cv.wait(0.1)
                got = list(self.new); self.new.clear(); flush, self.flush = self.flush, False
            try:
                for at, a, p in got:
                    if p is not None and self.want and self.plain is None: self.plain, self.pvad = self.buf.copy(), Vad()
                    if p is None: p = a   # no plain copy of this piece: the usual one stands in
                    gap = at - (self.base + len(self.buf))
                    if gap > 10 * SR:   # the page lost its place: start over
                        self.seg, self.buf, self.base, self.seen, self.pfrom = None, self.buf[:0], at, -(-at // HOP), None
                        if self.plain is not None: self.plain = self.buf
                    elif gap > 0: a, p = (np.concatenate([np.zeros(gap, np.float32), x]) for x in (a, p))
                    self.buf = np.concatenate([self.buf, a])
                    if self.iso: self.iso.feed(self.base + len(self.buf) - len(a), a)
                    if self.plain is not None: self.plain = np.concatenate([self.plain, p])
                self.check()
                n = (self.base + len(self.buf)) // HOP
                if n > self.seen:
                    if self.seen * HOP < self.base: self.seen = -(-self.base // HOP)
                    if n > self.seen:
                        i = self.seen * HOP - self.base; j = i + (n - self.seen) * HOP
                        ps = self.vad(self.buf[i:j]); qs = ps if self.plain is None else self.pvad(self.plain[i:j])
                        for p, q in zip(ps, qs): self.step(p, self.seen, q); self.seen += 1
                self.tick(flush)
                keep = (self.seg.start if self.seg else self.seen * HOP) - SR
                if self.pfrom is not None: keep = min(keep, max(self.pfrom * HOP - PRE, self.seen * HOP - 15 * SR))
                if keep - self.base > 2 * SR:
                    self.buf = self.buf[keep - self.base:]
                    if self.plain is not None: self.plain = self.plain[keep - self.base:]
                    self.base = keep
            except Exception as e:
                import traceback; traceback.print_exc(); self.call.note(f"ear: {e}"); time.sleep(0.2)
        self.close()

    def step(self, p, i, q=0.0):
        """One step of 32 ms. p: how much it is speech; q: the same for the plain copy."""
        s = self.seg; self.speech += p >= ON; self.loud.append(p >= OFF)
        if s is None or s.clean is None:
            self.run = self.run + 1 if p >= ON else 0
            if self.run >= 3:
                start = max(self.base, (i - 2) * HOP - PRE); self.run = 0
                if s: s.clean = max(s.start, start)
                else: s = self.seg = Seg(start, (i + 1) * HOP); s.voiced = 3; s.over = self.agent_talks()
        if s and i * HOP >= s.last and s.stop is None:
            if s.plain: p = max(p, q)
            if p >= OFF: s.last = (i + 1) * HOP; s.voiced += p >= ON
        if self.plain is not None: self.beside(q, i)

    def clip(self, i, j): return (self.plain if self.seg and self.seg.plain and self.plain is not None else self.buf)[max(0, i - self.base):max(0, j - self.base)].copy()

    # the plain copy of the mic ----------------------------------------------
    def beside(self, q, i):
        """Speech in the plain copy, step by step. When the agent's voice isn't in it, what the person says over the agent is taken from there,
        from its first word on, also when that was before the check knew."""
        if q >= ON:
            if self.pfrom is None: self.pfrom, self.ploud, self.psure = i, 0, False
            self.prun += 1; self.ploud += 1; self.plast = i; self.psure = self.psure or self.prun >= 3
        else:
            self.prun = 0
            if self.pfrom is not None and i - self.plast > (30 if self.psure else 3): self.pfrom = None
        if self.echoes is not False or self.pfrom is None or not self.psure or self.pfrom * HOP > self.talk_to + SR // 2: return
        s = self.seg; start = max(self.base, self.pfrom * HOP - PRE); last = (self.plast + 1) * HOP; over = self.pfrom * HOP < self.talk_to
        if s is None:
            s = self.seg = Seg(start, last); s.voiced, s.over, s.plain, s.clean = self.ploud, over, True, None
        elif not s.plain and s.stop is None and not s.fixed: s.plain = True; self.redo(s, min(s.start, start), max(s.last, last), max(s.voiced, self.ploud)); s.over = s.over or over

    def redo(self, s, start, last, voiced):
        """The turn's sound is another one now: what was written down of it is forgotten."""
        with self.cv:
            s.start = s.first = start; s.last, s.voiced = last, voiced
            s.took, s.text, s.v, s.at, s.clip, s.asked, s.asked_final, s.final = s.n, None, [], 0, None, 0, 0, 0
            s.used, s.rv, s.cl, s.asked_end = "raw", [], None, 0
        if s.guess: s.guess, s.told = 0, None; self.call.unguess()

    def check(self):
        """Is the agent's voice in the plain copy? Looked at again and again while it speaks. Yes, once: loudspeakers, the plain copy is of no
        use on this call. No: the person wears headphones, or the sound is off."""
        if self.plain is None: return
        s = self.seg; end = self.base + len(self.plain)
        if self.want and end - self.checked >= SR // 4 and end < self.talk_to + SR // 2:
            a = self.plain[max(self.talk_from, end - 2 * SR, self.base) - self.base:]
            now = time.time(); lines = [self.call.voiced_audio.get(t) for _, t, e in list(self.call.voiced) if t < now + 0.5 and e > now - 10]   # a page may play a line late
            lines = [x for x in lines if x is not None and len(x)]
            if len(a) >= 0.4 * SR and lines:
                self.checked = end; how, along = max((comes_back(x, a) for x in lines), key=lambda r: (r[0] >= ECHO and r[1] >= ECHO_ALONG, r[0])); yes = how >= ECHO and along >= ECHO_ALONG
                if yes or self.echoes is None and self.talked >= 0.8 * SR:
                    self.echoes = yes; print(f"phone: call {self.call.id} the agent's voice {'is' if self.echoes else 'is not'} in the plain mic ({how:.1f}, {along:.2f})", flush=True)
        if self.echoes:
            self.want = False
            if s and s.plain:
                s.plain = False
                if s.clean is not None: self.redo(s, max(s.clean, s.start) if s.fixed else s.clean, s.last, s.voiced)
                else:   # only the agent's own voice, or a person nobody can tell from it
                    c = self.call; c.partial = ""; c.emit("partial", text="")
                    if s.guess: c.unguess()
                    c.carry_on(cut=s.cut, ducked=s.ducked); self.seg = None
        elif self.talked >= PLAIN * SR: self.want = False
        if not self.want and not (self.seg and self.seg.plain): self.plain = self.pvad = self.pfrom = None

    def job(self, kind, s, upto):
        with self.cv: self.busy += 1
        s.asked = upto; s.n += 1; n = s.n
        if kind == "final": s.asked_final = upto
        i, plain = s.start, s.plain; a = self.clip(i, upto + (int(READY * SR) if kind == "final" else 0)); part = len(s.fixed)
        def go():
            t0 = time.time()
            try:
                check = kind == "final" or self.agent_talks() or len(a) >= 1.5 * SR; stop = None
                b, rv, v, used = self.two(i, a, kind) if check and not plain else (None, None, None, "raw"); x = b if used == "clean" else a
                text = self.asr(x) if used != "other" else ""
                if used == "raw": v = []
                if used == "clean" and kind == "early": stop = self.over_at(a, b, text)
                if words(text) and check:
                    if used == "raw": v = rv if rv is not None else self.voice.look(a)
                    cut = self.voice.others(v) if kind == "final" else []
                    if cut:   # someone else spoke in the same breath: write down the rest without them
                        x = x.copy()
                        for k, j in cut: x[k:j] = 0
                        text = self.asr(x); v = [z for z in v if (z[0], z[1]) not in cut]
                with self.cv:
                    if self.seg is s and len(s.fixed) == part and n > s.took:
                        s.took, s.text, s.v, s.at, s.clip = n, text, v or s.v, upto, a
                        s.used, s.rv, s.cl = used, rv or v, b
                        if kind == "final": s.final = upto
                        if v: s.match = self.voice.theirs(v) or any(x >= self.voice.bar(d / SR) for d, x in s.seen)
                        if stop and s.stop is None: s.stop = s.last = i + stop; s.asked_final = s.final = 0
                        elif v and kind == "early": self.crowd(s, v)
                self.log.append((kind, round(len(a) / SR, 2), round(time.time() - t0, 2)))
                del self.log[:-50]
            except Exception as e: self.call.note(f"ear {kind}: {type(e).__name__}: {e}"); s.text = s.text or ""; s.final = upto if kind == "final" else s.final
            finally:
                with self.cv: self.busy -= 1; self.cv.notify_all()
        self.pool.submit(go)

    def two(self, i, a, kind):
        """Both copies of a piece of the call that starts at sample i: (the cleaned one or None, the voice check of the usual one or None, that of the
        copy to go by, which one that is). Not there in time: the usual one, as if there were no other."""
        none = None, None, None, "raw"
        if not self.iso or self.voice.open: return none
        b = self.iso.get(i, i + len(a), 0.3 if kind == "final" else 0.15, spare=int((0.1 if kind == "final" else 0.3) * SR))
        if b is None or len(b) < HOP: return none
        v = self.voice.look(a)
        if not v: return b, v, v, "raw"
        w = self.voice.look(b); pa, pb = (Vad()(x[:len(x) // HOP * HOP]) for x in (a, b))
        used, _ = isolate.pick(self.np, a, b, v, w, pa, pb, lambda n: self.voice.bar(n / SR))
        return b, v, {"clean": w, "other": [(j, k, 0.0) for j, k, _ in v], "raw": v}[used], used

    def over_at(self, a, b, text):
        """Where the person stopped, when somebody else talks on after them; None when they are still at it. The cleaned copy says where; it can lose
        the person for a second, so the usual one must agree that what comes after isn't them."""
        end = loud = 0
        for k, p in enumerate(Vad()(b[:len(b) // HOP * HOP])):
            loud = p >= ON or loud and p >= OFF
            if loud: end = (k + 1) * HOP
        if not end or len(b) - end < pause(text) * SR: return None
        v = self.voice.look(a[end + SR // 10:]); return end if v and not self.voice.theirs(v) else None

    def crowd(self, s, v):
        """Someone else talks on without a pause (a TV, a person nearby). After the person: their turn ends where their voice did. Without
        them: forget what was said so far, so that the person is heard quickly when they do speak."""
        if self.voice.open: return
        end, other = self.voice.split(v)
        if end is not None and other >= 1.5: s.stop = s.last = s.start + end; s.asked_final = s.final = 0
        elif end is None and other >= 4 and not s.fixed: s.start = max(s.start, self.seen * HOP - SR); s.took = s.n; s.text, s.v, s.match = "", [], False

    def tick(self, flush):
        s, c = self.seg, self.call
        if s is None: return
        now = self.seen * HOP; quiet = (now - s.last) / SR; said = s.voiced * HOP / SR
        gone = flush or time.time() - self.got_at > GONE
        if quiet < 0.3 and self.talking(): c.voice_at = time.time()
        over = s.over or self.agent_talks()
        if over and self.agent_talks() and said >= 0.2 and not s.ducked and not s.cut and not s.eased: s.ducked = True; c.emit("duck")
        if s.ducked and not s.cut and s.match is False: s.ducked, s.eased = False, True; c.emit("unduck")   # someone else: no need to hear the agent softly until they're done
        if s.guess and s.last > s.guess + 0.15 * SR: s.guess = 0; s.wrong += 1; c.unguess()   # they went on
        if s.text is not None and s.at > s.start: self.look(s, over, said)
        if self.seg is not s: return
        if (quiet >= READY or gone) and s.asked_final < s.last: return self.job("final", s, s.last)
        if quiet < READY and not self.busy and (now - max(s.asked, s.start + PRE) >= (0.35 if over and not s.cut else EARLY) * SR or self.alone(s)): return self.job("early", s, now)
        if s.asked_final == s.last == s.final:   # the words are ready for all that was said
            t = " ".join(s.fixed + [s.text or ""]).strip()
            if gone or s.stop or not words(t) or quiet >= pause(t): return self.finish(s, t)
            if not s.guess and s.wrong < GUESSES and words(t)[-1] not in HANG and (s.cut or not self.agent_talks()) and not self.why(s, t) and c.guess(t, cut=s.cut): s.guess, s.told = s.last, t
            if (s.last - s.start) / SR >= FIX and quiet >= 0.3: self.fix(s)
        elif (now - s.start) / SR >= LONG and s.at > s.start and not self.busy: self.fix(s)

    def alone(self, s):
        """Their voice has just been quiet long enough in the cleaned copy, while the mic still hears somebody: time for a look."""
        if s.used != "clean" or s.stop: return False
        end, upto = self.iso.last(s.start, ON, OFF)
        if not end or end == s.asked_end or upto - end < pause(s.text) * SR: return False
        s.asked_end = end; return True

    def fix(self, s):
        """A long turn's first part is settled; the turn goes on."""
        if words(s.text): s.fixed.append(s.text.strip())
        s.seen += [(j - i, x) for i, j, x in s.v]; s.start = s.at; s.text, s.v = None, []

    def look(self, s, over, said):
        """New words: show them, and decide whether they stop the agent."""
        t = " ".join(s.fixed + [s.text or ""]).strip(); c = self.call
        show = t if s.match is not False else ""   # someone else's words don't show up as theirs
        if show != c.partial and (words(show) or not show): c.partial = show; c.emit("partial", text=show)
        if not over or s.cut or not self.agent_talks(): return
        w = words(t)
        if not w or nod(t) or self.own(s, t): return
        strong = w[0] in STOP or len(w) >= 2
        if strong and said >= 0.35 and self.voice.theirs(s.v): s.cut = True; c.cut_in()

    def own(self, s, t):
        """The agent's own voice, unless the voice check knows better: people do repeat its words."""
        return echo(t, self.call.spoken) and not any(x >= SURE for *_, x in s.v)

    def why(self, s, text):
        """Why this isn't the person's turn, or None when it is."""
        if not words(text): return "another voice" if s.used == "other" else "no words"
        if s.over and self.own(s, text): return "the agent's own voice"
        if not (self.voice.theirs(s.v) or any(x >= self.voice.bar(n / SR) for n, x in s.seen)): return "another voice"
        if s.over and not s.cut and nod(text): return "a nod"

    def finish(self, s, text):
        """The turn is over: theirs, or something to ignore."""
        c = self.call; c.partial = ""
        quiet = (self.seen * HOP - s.last) / SR
        v, why = s.v, self.why(s, text)
        if why and s.told: text, why = s.told, None   # these words did count
        if why in (None, "another voice") and s.clip is not None:
            # Both copies agree that it's somebody else: that ends the check slowly, so nobody is locked out, and not at all while a voice goes on and on. That is a TV: a person waits for an answer
            half = s.used == "other" and not self.voice.theirs(s.rv); busy = sum(self.loud) > 0.5 * self.loud.maxlen
            self.voice.learn(s.clip, s.rv, why is None, counts=0 if s.over or half and busy else 0.5 * (s.voiced * HOP >= SR) if half else len(words(text)) >= 3 or s.used == "other")
        if why is None and self.iso and not s.plain: self.sample(s)
        best = max([x for *_, x in v] + [x for _, x in s.seen], default=None)
        print(f"phone: call {c.id} heard {len(words(text))} words in {(s.last - s.first) / SR:.1f}s, waited {quiet:.2f}s"
              + (f", voice {best:.2f}" if best is not None else "") + (", other voices taken out" if s.used == "clean" else "") + (f": ignored ({why})" if why else ""), flush=True)
        if s.clip is not None and (why == "another voice" or why == "no words" and s.voiced * HOP > 1.5 * SR):   # kept on this machine only, to tune on
            try: c.keep(s.clip)
            except Exception as e: c.note(f"keep: {e}")
        try:
            if why: c.emit("partial", text=""); c.carry_on(cut=s.cut, ducked=s.ducked)
            else: c.last = time.time(); c.take_turn(text, cut=s.cut, told=bool(s.guess) and words(text) == words(s.told))
        finally: self.seg = self.pfrom = None   # last: until then the mouth waits, so the next line can't slip out ahead of this

    def sample(self, s):
        """Three seconds of the person from this very call, for the model that takes other voices out: with those it does far better than with old ones."""
        best = max((x for i, j, x in s.rv if j - i >= 1.2 * SR), default=0)
        if best < self.iso.best + 0.05: return
        x = isolate.sample(self.np, s.clip, s.rv, s.cl)
        if x is None: return
        self.iso.best = best; self.iso.take(x)
        try: isolate.save(x)   # the next call starts with it
        except OSError as e: self.call.note(f"voice sample: {e}")


class Mouth:
    """The agent's lines, spoken in order by a thread of their own, so the agent keeps thinking while a sentence is made into sound."""
    def __init__(self, call, held=lambda: False, soon=lambda: False):
        """held: the next line waits; soon: it waits, but it can be made into sound meanwhile."""
        self.call, self.held, self.soon, self.made = call, held, soon, None
        self.q, self.cv, self.epoch, self.now = deque(), threading.Condition(), 0, False
        threading.Thread(target=self.loop, daemon=True).start()

    def put(self, text, brain):
        with self.cv: self.q.append((text, brain, False)); self.cv.notify_all()

    def first(self, lines, brain):
        """Lines that were cut off, said once more before the rest."""
        with self.cv: self.q.extendleft((t, brain, True) for t in reversed(lines)); self.cv.notify_all()

    def mark(self, fn):
        """fn runs once everything before it was sent."""
        with self.cv: self.q.append((fn, None, False)); self.cv.notify_all()

    def clear(self):
        """Drop what wasn't spoken yet; the marks still run. Returns the dropped lines."""
        with self.cv:
            gone = [t for t, *_ in self.q if not callable(t)]
            self.q = deque(x for x in self.q if callable(x[0])); self.epoch += 1; self.cv.notify_all()
        return gone

    def ready(self):
        """The next line's sound is there."""
        return bool(self.made and self.made[0] == self.q[0][0])

    def busy(self): return self.now or any(not callable(t) for t, *_ in list(self.q))

    def drain(self, timeout=6):
        """Wait until every line so far was sent to the page."""
        end = time.time() + timeout
        with self.cv:
            while self.busy() and time.time() < end and not self.call.ended: self.cv.wait(0.1)

    def loop(self):
        """A line stays in the queue while it is made into sound, so one that is cut off meanwhile (clear) or put behind another (first) isn't
        said. Whether it may be said is asked again at the last moment (call.say, live)."""
        while not self.call.ended:
            with self.cv:
                while not self.call.ended and (not self.q or not callable(self.q[0][0]) and self.held() and (self.ready() or not self.soon())):
                    self.cv.wait(0.03 if self.q else 0.5)
                if self.call.ended: return
                line = x, brain, again = self.q[0]; ready = self.ready(); make = not ready and brain is self.call.brain and not callable(x)
                if not make: self.q.popleft(); ep, self.now, made = self.epoch, not callable(x), self.made[1] if ready else None
            if make:
                try: self.made = (x, self.call.sound(x))
                except Exception as e: self.made = (x, None); self.call.note(f"tts: {e}")
                continue
            try:
                if callable(x): x()
                elif self.call.say(x, brain, again=again, live=lambda: self.epoch == ep and not self.held(), made=made) is False:
                    with self.cv:   # they began to speak just now: it waits its turn again
                        if self.epoch == ep: self.q.insert(0 if again else sum(1 for *_, g in self.q if g), line)
                else: self.made = None
            except Exception as e: self.call.note(f"mouth: {type(e).__name__}: {e}")
            finally:
                with self.cv: self.now = False; self.cv.notify_all()
