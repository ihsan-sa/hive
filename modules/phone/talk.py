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
 - doesn't wait for a TV or someone else who goes on talking: the turn ends where the person's own voice did."""
import os, re, threading, time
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

    def learn(self, a, v, took, counts=True):
        """After a turn. Two real turns in a row that didn't match, with none before that did: the check is wrong about today's mic, so it stands aside."""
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
            self.misses += 1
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


class Ear:
    def __init__(self, call, ref=None, asr=None):
        import numpy as np
        self.np, self.call, self.voice = np, call, Voice(ref)
        self.asr = asr or transcribe
        self.vad = Vad(); self.buf = np.zeros(0, np.float32); self.base = 0   # buf[0] is sample `base` of the call
        self.have = 0; self.seen = 0; self.run = 0                            # samples received; steps looked at; loud steps in a row
        self.new, self.cv = deque(), threading.Condition()
        self.seg, self.play, self.got_at, self.flush = None, 0.0, time.time(), False
        self.pool = ThreadPoolExecutor(2, thread_name_prefix=f"ear-{call.id}"); self.busy = 0
        self.closed = False; self.log = []
        threading.Thread(target=self.loop, daemon=True).start()

    # from the page ---------------------------------------------------------
    def feed(self, at, pcm, play=0.0, end=False):
        """at: the first sample's place in the call's sound. A piece sent twice (the network was slow) counts once."""
        a = self.np.frombuffer(pcm[:len(pcm) // 2 * 2], "<i2").astype(self.np.float32) / 32768
        with self.cv:
            if at < self.have: a = a[self.have - at:]; at = self.have
            if len(a): self.new.append((at, a)); self.have = at + len(a)
            self.play = play; self.got_at = time.time()
            if end: self.flush = True
            self.cv.notify_all()
        return self.have

    def close(self):
        with self.cv: self.closed = True; self.cv.notify_all()
        self.pool.shutdown(wait=False)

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
                for at, a in got:
                    gap = at - (self.base + len(self.buf))
                    if gap > 10 * SR: self.seg, self.buf, self.base, self.seen = None, self.buf[:0], at, -(-at // HOP)   # the page lost its place: start over
                    elif gap > 0: a = np.concatenate([np.zeros(gap, np.float32), a])
                    self.buf = np.concatenate([self.buf, a])
                n = (self.base + len(self.buf)) // HOP
                if n > self.seen:
                    if self.seen * HOP < self.base: self.seen = -(-self.base // HOP)
                    if n > self.seen:
                        i = self.seen * HOP - self.base
                        for p in self.vad(self.buf[i:i + (n - self.seen) * HOP]): self.step(p, self.seen); self.seen += 1
                self.tick(flush)
                keep = (self.seg.start if self.seg else self.seen * HOP) - SR
                if keep - self.base > 2 * SR: self.buf = self.buf[keep - self.base:]; self.base = keep
            except Exception as e:
                import traceback; traceback.print_exc(); self.call.note(f"ear: {e}"); time.sleep(0.2)
        self.close()

    def step(self, p, i):
        s = self.seg
        if s is None:
            self.run = self.run + 1 if p >= ON else 0
            if self.run >= 3:
                s = self.seg = Seg(max(self.base, (i - 2) * HOP - PRE), (i + 1) * HOP); s.voiced = 3; s.over = self.agent_talks(); self.run = 0
        elif p >= OFF and s.stop is None:
            s.last = (i + 1) * HOP; s.voiced += p >= ON

    def clip(self, i, j): return self.buf[max(0, i - self.base):max(0, j - self.base)].copy()

    def job(self, kind, s, upto):
        with self.cv: self.busy += 1
        s.asked = upto; s.n += 1; n = s.n
        if kind == "final": s.asked_final = upto
        a = self.clip(s.start, upto + (int(READY * SR) if kind == "final" else 0)); part = len(s.fixed)
        def go():
            t0 = time.time()
            try:
                text = self.asr(a); v = []
                if words(text) and (kind == "final" or self.agent_talks() or len(a) >= 1.5 * SR):
                    v = self.voice.look(a)
                    cut = self.voice.others(v) if kind == "final" else []
                    if cut:   # someone else spoke in the same breath: write down the rest without them
                        b = a.copy()
                        for i, j in cut: b[i:j] = 0
                        text = self.asr(b); v = [x for x in v if (x[0], x[1]) not in cut]
                with self.cv:
                    if self.seg is s and len(s.fixed) == part and n > s.took:
                        s.took, s.text, s.v, s.at, s.clip = n, text, v or s.v, upto, a
                        if kind == "final": s.final = upto
                        if v: s.match = self.voice.theirs(v) or any(x >= self.voice.bar(d / SR) for d, x in s.seen)
                        if v and kind == "early": self.crowd(s, v)
                self.log.append((kind, round(len(a) / SR, 2), round(time.time() - t0, 2)))
                del self.log[:-50]
            except Exception as e: self.call.note(f"ear {kind}: {type(e).__name__}: {e}"); s.text = s.text or ""; s.final = upto if kind == "final" else s.final
            finally:
                with self.cv: self.busy -= 1; self.cv.notify_all()
        self.pool.submit(go)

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
        if quiet < READY and not self.busy and now - max(s.asked, s.start + PRE) >= (0.35 if over and not s.cut else EARLY) * SR: return self.job("early", s, now)
        if s.asked_final == s.last == s.final:   # the words are ready for all that was said
            t = " ".join(s.fixed + [s.text or ""]).strip()
            if gone or s.stop or not words(t) or quiet >= pause(t): return self.finish(s, t)
            if not s.guess and s.wrong < GUESSES and words(t)[-1] not in HANG and (s.cut or not self.agent_talks()) and not self.why(s, t) and c.guess(t, cut=s.cut): s.guess, s.told = s.last, t
            if (s.last - s.start) / SR >= FIX and quiet >= 0.3: self.fix(s)
        elif (now - s.start) / SR >= LONG and s.at > s.start and not self.busy: self.fix(s)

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
        if not words(text): return "no words"
        if s.over and self.own(s, text): return "the agent's own voice"
        if not (self.voice.theirs(s.v) or any(x >= self.voice.bar(n / SR) for n, x in s.seen)): return "another voice"
        if s.over and not s.cut and nod(text): return "a nod"

    def finish(self, s, text):
        """The turn is over: theirs, or something to ignore."""
        c = self.call; c.partial = ""
        quiet = (self.seen * HOP - s.last) / SR
        v, why = s.v, self.why(s, text)
        if why and s.told: text, why = s.told, None   # these words did count
        if why in (None, "another voice") and s.clip is not None: self.voice.learn(s.clip, v, why is None, counts=not s.over and len(words(text)) >= 3)
        best = max([x for *_, x in v] + [x for _, x in s.seen], default=None)
        print(f"phone: call {c.id} heard {len(words(text))} words in {(s.last - s.first) / SR:.1f}s, waited {quiet:.2f}s"
              + (f", voice {best:.2f}" if best is not None else "") + (f": ignored ({why})" if why else ""), flush=True)
        if s.clip is not None and (why == "another voice" or why == "no words" and s.voiced * HOP > 1.5 * SR):   # kept on this machine only, to tune on
            try: c.keep(s.clip)
            except Exception as e: c.note(f"keep: {e}")
        try:
            if why: c.emit("partial", text=""); c.carry_on(cut=s.cut, ducked=s.ducked)
            else: c.last = time.time(); c.take_turn(text, cut=s.cut, told=bool(s.guess) and words(text) == words(s.told))
        finally: self.seg = None   # last: until then the mouth waits, so the next line can't slip out ahead of this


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
