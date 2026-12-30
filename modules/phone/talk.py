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
 - takes other people and TVs out (isolate.py): beside the mic runs a cleaned copy with only the person's voice in it. A turn is written down
   from that copy when the person is provably still whole in it, and from the mic itself in every other case. The model needs 3 s of the
   person: a call starts with those kept from an earlier one and changes to its own as soon as a turn has 3 good ones (Ear.sample);
 - when they talk over the agent: turns the voice down at once, and stops it only for real words in their voice. After a cough, a noise,
   an "mm-hmm" or someone else's voice the agent carries on;
 - doesn't wait for a TV or someone else who goes on talking: the turn ends where the person's own voice did;
 - on a desktop Chrome gets a second, plain copy of the mic, without the browser's echo remover. The remover takes the person's words away too
   when the agent has just begun to speak. The plain copy counts only while the agent's voice isn't in it (headphones): see Ear.check."""
import math, os, re, threading, time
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
HOLD = 0.07                          # s of quiet after which none is started: the one for good is due, and it would have to share the processor. Not while the agent talks: those can stop it
BESIDE = 0.3                         # s the mic goes on hearing somebody after their voice ended in the cleaned copy: someone else, not the tail of a word
TAIL = 0.15                          # s of quiet at the end of a look: no word was cut there
FIX = 12.0                           # s: a longer turn is written down in parts at its pauses, or the last part would take seconds
LONG = 60.0                          # s without one pause: write down what there is
UNSURE = 1.5                         # s that a turn stays open for a word that could be theirs too, with somebody close by
SKIP = 1.0                           # s of somebody's speech without a word written down: the model left it out
GONE = 3.0                           # s without any sound from the page while they talk: the page is gone or muted, take what there is
THREADS = int(os.environ.get("PHONE_TALK_THREADS", "6"))
ASR, ASR_REPO = "parakeet-tdt-0.6b-v2-int8", "istupakov/parakeet-tdt-0.6b-v2-onnx"
ASR_FILES = ["config.json", "vocab.txt", "nemo128.onnx", "encoder-model.int8.onnx", "decoder_joint-model.int8.onnx"]
HI, LO = float(os.environ.get("PHONE_TALK_THR", "0.25")), float(os.environ.get("PHONE_TALK_THR_SHORT", "0.15"))   # voice check, see README "Whose voice"
ECHO, ECHO_ALONG = 17.0, 0.13       # the agent's line is in the plain copy of the mic (comes_back): it stands out this much at one delay, and at that delay fits in most moments of the line.
                                    # The first alone says yes to a person who only starts to talk (107 of 336 made-up calls; with both 1), who then loses the start of the sentence
PLAIN = 10.0                         # s of the agent's voice after which the plain copy isn't needed any more: the echo remover has settled
CUT, CUT_STOP = 0.30, 0.20           # how much like them a voice must sound to stop the agent, and when it says "stop" or "wait". In the first second nobody else of 110 got 0.30; 9 in 10 of the person's
                                     # "stop"-length pieces get 0.20. A voice that falls short is looked at again 0.35 s later, and at its end the usual bar counts
LEFT = -9.0                          # dB. Loudspeakers: the agent's voice is taken out of the plain copy, and what is left can sound a little like the person (0.22) and have words in it. It is 10 dB or
                                     # more below that copy; of 48 short phrases the person said over the agent, 44 were less than 8 dB below. Anything quieter than this must score CUT
FLOOR = (0.20, 0.25)               # with a TV or other people around: the least the cleaned copy must score to be the person. What a TV leaves in it scores up to about 0.24; 9 in 10 of the person's turns are over 0.23
FRONT = (0.65, 4)                   # somebody beside the person before their first word: scores under this part of theirs, and is this many dB quieter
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


def spelled(a):
    """What the model writes down in one go: [(word, start, end)] in seconds."""
    import numpy as np
    pk = float(np.abs(a).max()) if len(a) else 0.0
    if pk < 1e-4 or len(a) < 0.2 * SR: return []
    asr = _once("asr", _asr); r = _once("timed", asr.with_timestamps).recognize(a * min(20.0, 0.5 / pk), sample_rate=SR); out = []
    for t, at in zip(r.tokens or [], r.timestamps or []):
        if t[:1] in " \u2581" or not out: out.append([t.strip(" \u2581"), at, at])
        else: out[-1][0] += t; out[-1][2] = at
    return [(w, i, j + 0.08) for w, i, j in out if any(x.isalnum() for x in w)]


def skipped(said, a):
    """Where in a somebody speaks for a second or more and no word was written down: [(from, to)] in seconds."""
    out, at, n = [], 0.0, len(a) / SR
    for i, j in [(i, j) for _, i, j in said] + [(n, n)]:
        if i - at >= SKIP: out.append((at, i))
        at = max(at, j)
    if out: p = Vad()(a[:len(a) // HOP * HOP]); out = [(f, g) for f, g in out if (p[int(f * SR / HOP):int(g * SR / HOP)] > ON).sum() * HOP >= 0.6 * SR]
    return out


def timed(a):
    """The same words, each with where it is: [(word, start, end)] in seconds. When two people talk at once the model leaves out whole seconds of
    speech, and writes most of it down when it gets that piece alone: so it gets those again."""
    said = spelled(a); more = []
    for f, g in skipped(said, a) if said else []:
        k = max(0, int((f - 0.1) * SR)); d = k / SR
        more += [(w, i + d, j + d) for w, i, j in spelled(a[k:int((g + 0.1) * SR)]) if i + d >= f - 0.05 and j + d <= g + 0.1]
    return sorted(said + more, key=lambda w: w[1])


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
        self.company, self.best = False, 0.0   # other voices are around (Ear.tick); the best the cleaned copy scored in this call
        self.sure = False   # it was them for sure at least once in this call: the check works on this mic

    def look(self, a, ps=None):
        """[(start, end, how much it sounds like them)] per stretch of speech, or for the given ones."""
        if self.ref is None: return []   # no enrolled voice, or no speaker.py (a release has none)
        import speaker
        try:
            v = speaker.voices(a, self.ref, ps)
            if self.today is not None and v:
                w = speaker.voices(a, self.today, [(i, j) for i, j, _ in v])
                v = [(i, j, max(c, d - 0.1)) for (i, j, c), (_, _, d) in zip(v, w)]
            return v
        except Exception as e: print(f"phone: voice check failed, letting it through: {e}", flush=True); return []

    @staticmethod
    def bar(s): return LO if s <= 1.5 else HI if s >= 3 else LO + (HI - LO) * (s - 1.5) / 1.5

    def floor(self, clean):
        """What a stretch of the cleaned copy must score to be the person, while other people or a TV are around: more than the bar for a short one, which a
        TV that slips through reaches now and then. The person's own stay above it: they are cleaned too."""
        return min(FLOOR[1], max(FLOOR[0], 0.4 * self.best)) if clean and self.company else 0

    def theirs(self, v, least=0): return self.open or not v or any(c >= max(least, self.bar((j - i) / SR)) for i, j, c in v)

    def split(self, v, clean=False):
        """(where their last stretch ends or None, seconds of clearly someone else after it). In the cleaned copy a TV sounds a little like the
        person; next to a stretch that is surely theirs, missing the bar is enough to tell it apart."""
        far, least = 1.0 if clean and max((c for *_, c in v), default=0) >= 2 * HI else 0.5, self.floor(clean)
        end = max((j for i, j, c in v if c >= max(least, self.bar((j - i) / SR))), default=None)
        return end, sum(j - i for i, j, c in v if i >= (end or 0) and c < far * self.bar((j - i) / SR)) / SR

    def turned(self, a, v, best=0):
        """Where the person's voice ends in a, with someone else after it. 0: nobody clearly else after it. None: the person isn't in it."""
        lev = lambda i, j: 10 * math.log10(float((a[i:j] ** 2).mean()) + 1e-9); best = max([best] + [c for i, j, c in v if j - i >= 0.8 * SR])
        own = [(i, j) for i, j, c in v if c >= max(self.bar((j - i) / SR), 0.4 * best, self.floor(True))]
        if self.open or not own: return None
        rest = [(i, j, c) for i, j, c in v if i >= own[-1][1]]; secs = sum(j - i for i, j, _ in rest) / SR
        if secs < 0.4 or max(c for *_, c in rest) >= 0.5 * best: return 0
        return own[-1][1] if secs >= 1 or max(lev(i, j) for i, j, _ in rest) < max(lev(i, j) for i, j in own) - 4 else 0   # a short one must be quieter too

    def others(self, v):
        """Stretches that are clearly somebody else, in a turn that has the person in it too."""
        if self.open or not v or max(c for *_, c in v) < 0.35: return []
        return [(i, j) for i, j, c in v if j - i >= 0.8 * SR and c < 0.5 * self.bar((j - i) / SR)]

    def learn(self, a, v, took, counts=1):
        """After a turn. Two real turns in a row that didn't match, with none before that did: the check is wrong about today's mic, so it stands aside.
        counts: how much of a miss this one is."""
        if self.ref is None: return
        import numpy as np, speaker
        best = max((c for i, j, c in v if j - i >= 1.2 * SR), default=0); self.sure |= max(best, self.best) >= SURE
        if best >= SURE and self.company: self.open = False   # with a TV in the sound, the TV would sound like them from then on
        elif best >= SURE:
            e = speaker.embed(np.concatenate([a[i:j] for i, j, c in v if c >= SURE and j - i >= 1.2 * SR]))
            if e is not None:
                t = e if self.today is None else self.today * self.n + e; self.today = t / np.linalg.norm(t); self.n += 1
            self.open = False
        if took: self.misses = 0
        elif counts:
            self.misses += counts
            if self.misses >= 2 and not self.sure: self.open = True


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
        self.late = 0                    # looks for which the cleaned copy wasn't there in time
        self.used, self.rv, self.cl = "raw", [], None   # the last look: which copy it went by (isolate.pick); the voice check of the usual copy; the cleaned one
        self.kept = 0                    # said over the agent, on loudspeakers: how much of the sound was left once the agent's voice was out, in dB (Ear.kept)
        self.checked = False             # the last look asked whose voice it is: a short one doesn't while the agent is silent
        self.asked_end = self.ended = 0  # the end of their voice in the cleaned copy: up to here the sound after it was looked into; the one after which it isn't them
        self.losing = 0                  # how many looks in a row said so
        self.lost = 0                    # the one after which it is them: the cleaned copy lost them there
        self.turned = self.asked_turn = 0   # someone else talks on in the cleaned copy too: their voice ended here; the sample up to which that was last asked
        self.judged = 0                  # what came after the end of their voice was looked at up to here, and wasn't them
        self.head, self.begun = 0, False # a TV was on before their first word: where that word is (begin); nothing more to find there
        self.whole = None                # what the last look for good found, once a later look has gone past it: it counts again if they turn out to have ended there
        self.clean = start               # where the usual copy had speech too; None: not so far
        self.near, self.mine, self.since = False, 0, 0  # somebody talks close by, so whose it is gets asked word by word (among); the end of their last word so far
        self.maybe, self.scores, self.own = 0, {}, []   # the end of the last word that could be theirs too; the voice scores so far; their words, with their times in the call


class Ear:
    def __init__(self, call, ref=None, asr=None, timed=None):
        import numpy as np
        self.np, self.call, self.voice = np, call, Voice(ref)
        self.asr, self.timed = asr or transcribe, timed or (None if asr else globals()["timed"])   # timed: None: without it nothing is asked word by word
        self.vad = Vad(); self.buf = np.zeros(0, np.float32); self.base = 0   # buf[0] is sample `base` of the call
        self.iso = None                                                       # the copy with the other voices taken out; needs to know whose voice stays
        if ref is not None and isolate.load(): self.iso = isolate.Clean(Vad, isolate.saved(), say=lambda t: print(f"phone: call {call.id} {t}", flush=True), busy=lambda: call.stopped is not None)
        self.have = 0; self.seen = 0; self.run = 0                            # samples received; steps looked at; loud steps in a row
        self.new, self.cv = deque(), threading.Condition()
        self.seg, self.play, self.got_at, self.flush = None, 0.0, time.time(), False
        self.pool = ThreadPoolExecutor(2, thread_name_prefix=f"ear-{call.id}"); self.busy = 0
        self.side, self.asking = ThreadPoolExecutor(1, thread_name_prefix=f"ear-end-{call.id}"), False   # after(): short looks that must not wait behind the long ones
        self.on = 0                                                          # where the last sound of a voice was, whoever's
        self.turning = False                                                  # turn(): the same, for a voice the cleaned copy lets through
        self.others = -LONG * SR                                              # where somebody else was last heard
        self.closed = False; self.log = []
        self.pieces, self.peak, self.speech = 0, 0.0, 0                       # for came_in(): pieces received, the loudest sample, steps with a voice in them
        self.loud = deque(maxlen=12 * SR // HOP)                              # the last 12 s: which steps had a voice in them
        self.plain = self.pvad = None                                         # the plain copy of the mic, always as long as buf, and its own speech finder
        self.want, self.echoes, self.checked = True, None, 0                  # is it still of use; is the agent's voice in it (None: not known yet)
        self.washing = self.wet = False; self.washed, self.old = 0, None      # wash(): it goes on; for the sound that comes in now; buf up to here; the turn from before it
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
        self.pool.shutdown(wait=False); self.side.shutdown(wait=False)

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
                    if p is not None and self.want and self.plain is None and not self.washing: self.plain, self.pvad = self.buf.copy(), Vad()
                    if p is None: p = a   # no plain copy of this piece: the usual one stands in
                    gap = at - (self.base + len(self.buf))
                    if gap > 10 * SR:   # the page lost its place: start over
                        self.seg, self.buf, self.base, self.seen, self.pfrom = None, self.buf[:0], at, -(-at // HOP), None
                        if self.plain is not None: self.plain = self.buf
                        self.wet = False
                    elif gap > 0: a, p = (np.concatenate([np.zeros(gap, np.float32), x]) for x in (a, p))
                    self.buf = np.concatenate([self.buf, a])
                    if self.iso: self.iso.feed(self.base + len(self.buf) - len(a), p if self.plain is not None or self.washing else a)
                    if self.plain is not None: self.plain = np.concatenate([self.plain, p])
                self.check()
                n = self.wash() // HOP
                if n > self.seen:
                    if self.seen * HOP < self.base: self.seen = -(-self.base // HOP)
                    if n > self.seen:
                        i = self.seen * HOP - self.base; j = i + (n - self.seen) * HOP
                        ps = self.vad(self.buf[i:j]); qs = ps if self.plain is None else self.pvad(self.plain[i:j])
                        for p, q in zip(ps, qs): self.step(p, self.seen, q); self.seen += 1
                if self.old: self.again()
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
                else: s = self.seg = Seg(start, (i + 1) * HOP); s.voiced = 3; s.over = self.agent_talks() or self.wet and start < self.talk_to
        if s and i * HOP >= s.last and s.stop is None:
            if s.plain: p = max(p, q)
            if p >= OFF: s.last = (i + 1) * HOP; s.voiced += p >= ON
        if p >= OFF: self.on = (i + 1) * HOP
        if self.plain is not None: self.beside(q, i)

    def clip(self, i, j):
        if self.wet: j = min(j, self.washed)
        return (self.plain if self.seg and self.seg.plain and self.plain is not None else self.buf)[max(0, i - self.base):max(0, j - self.base)].copy()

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
            s.used, s.rv, s.cl, s.kept, s.asked_end, s.ended, s.lost, s.whole = "raw", [], None, 0, 0, 0, 0, None
            s.head, s.begun, s.near, s.mine, s.maybe, s.since, s.scores, s.own = 0, False, False, 0, 0, 0, {}, []
        if s.guess: s.guess, s.told = 0, None; self.call.unguess()

    def check(self):
        """Is the agent's voice in the plain copy? Looked at again and again while it speaks. Yes, once: loudspeakers, the plain copy is only of
        use with that voice taken out (wash). No: the person wears headphones, or the sound is off."""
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
        if self.echoes and self.iso and self.iso.on() and not self.voice.open: self.speakers(s)
        elif self.echoes:
            self.want = False
            if self.iso: self.iso.swap(self.base, self.buf)   # the turns come from there
            if s and s.plain:
                s.plain = False
                if s.clean is not None: self.redo(s, max(s.clean, s.start) if s.fixed else s.clean, s.last, s.voiced)
                else:   # only the agent's own voice, or a person nobody can tell from it
                    c = self.call; c.partial = ""; c.emit("partial", text="")
                    if s.guess: c.unguess()
                    c.carry_on(cut=s.cut, ducked=s.ducked); self.seg = None
        elif self.talked >= PLAIN * SR: self.want = False
        if not self.want and not (self.seg and self.seg.plain): self.plain = self.pvad = self.pfrom = None

    # loudspeakers -----------------------------------------------------------
    def speakers(self, s):
        """The agent's voice is in the plain copy. The browser takes it out of the usual one, and in its first seconds the person's voice with it: what they
        say over the hello would lose its start. So all since the agent began to speak is heard again, from the plain copy with only the person's voice left in it."""
        at = s.start if s and s.fixed else min(self.talk_from, s.start) if s else self.talk_from
        with self.iso.cv: at = max(at, self.base, self.iso.at)
        k = max(0, self.seen - -(-at // HOP)); self.seen -= k; self.vad, self.run = Vad(), 0; self.on = min(self.on, self.seen * HOP)
        for _ in range(min(k, len(self.loud))): self.loud.pop()
        self.washing = self.wet = True; self.washed = self.seen * HOP
        self.old, self.seg = s, None; self.plain = self.pvad = self.pfrom = None

    def again(self):
        """The turn that was going on when speakers() started over: the new one takes its place. None: it was only the agent's own voice."""
        s, n, c = self.old, self.seg, self.call; self.old = None
        if s.guess: c.unguess()
        if n: n.cut, n.ducked, n.eased, n.fixed, n.seen = s.cut, s.ducked, s.eased, s.fixed, s.seen
        else: c.partial = ""; c.emit("partial", text=""); c.carry_on(cut=s.cut, ducked=s.ducked)

    def wash(self):
        """How far the sound may be looked at. On loudspeakers what comes in while the agent talks is replaced by the cleaned plain copy, a moment later.
        That ends when the browser has had the time to learn the room, or when the cleaning can't keep up: then the usual copy is used."""
        end, s = self.base + len(self.buf), self.seg
        if not self.washing: return end
        if self.wet or self.agent_talks() or self.seen * HOP < self.talk_to + SR // 2:
            if not self.wet: self.wet, self.washed = True, self.seen * HOP
            y = self.iso.get(self.washed, end, 0.2, spare=SR // 20)
            if y is None: y = self.iso.get(self.washed, end, 0, spare=end - self.washed)
            if y is None or end - self.washed - len(y) > 1.5 * SR or self.voice.open: self.washing = self.wet = self.want = False; return end
            i = self.washed - self.base; self.buf[i:i + len(y)] = y; self.washed += len(y)
            if not self.old and not self.agent_talks() and self.seen * HOP >= self.talk_to + SR // 2: self.wet = False   # also in the middle of a turn: the browser's copy is whole again
        if self.talked >= PLAIN * SR and s is None and not self.old: self.washing = self.wet = self.want = False
        return self.washed if self.wet else end

    def job(self, kind, s, upto):
        with self.cv: self.busy += 1
        s.asked = upto; s.n += 1; n = s.n
        if s.near and not s.own and not s.fixed and self.over(s): s.near = False
        if kind == "final": s.asked_final = upto
        i = s.start; a = self.clip(i, upto + (int(READY * SR) if kind == "final" else 0)); part = len(s.fixed); stop = s.stop or s.turned
        def go():
            t0 = time.time()
            try:
                check = kind == "final" or self.agent_talks() or len(a) >= 1.5 * SR
                b, rv, v, used, x, far = self.two(s, i, a, kind) if check and not s.near else (None, None, None, "raw", a, False); every, own = v, 0
                if s.near: return self.among(kind, s, i, a, upto, n, part, t0)
                if used == "clean" and kind == "early": own = self.voice.turned(b, v) or 0; own = own if own <= len(b) - TAIL * SR else 0
                elif used == "clean" and stop and upto >= stop: own = upto - i
                if own: x, v = self.fade(x, own), [z for z in v if z[0] < own]   # a TV that the cleaned copy lets through once they're silent
                known = rv if used == "raw" else v; idle = kind == "early" and used != "other" and bool(known) and not part and not self.voice.theirs(known, self.voice.floor(used == "clean"))   # somebody else so far: whose voice it is matters, the words don't
                text = self.asr(x) if used != "other" and not idle else ""
                if used == "raw" and not idle: v = []
                reach = upto if kind == "final" else 0   # the words are complete up to here
                if used == "clean" and kind == "early" and not idle:
                    end, _ = self.iso.last(i, ON, OFF); reach = i + len(b) if own or end and end <= i + len(b) - TAIL * SR else 0   # nothing of theirs is missing: no need for another look
                if words(text) and check:
                    if used == "raw": v = rv or self.voice.look(a)   # the cleaned copy may be a little behind, and what there was of it too short to tell
                    cut = self.voice.others(v) if reach else []
                    if cut:   # someone else spoke in the same breath: write down the rest without them
                        x = x.copy()
                        for k, j in cut: x[k:j] = 0
                        text = self.asr(x); v = [z for z in v if (z[0], z[1]) not in cut]
                with self.cv:
                    late = kind == "final" and s.turned and not stop and upto > s.turned + TAIL * SR   # asked before anyone knew that the other voice had taken over
                    if self.seg is s and len(s.fixed) == part and n > s.took and not late and not s.near:
                        stop0 = s.stop
                        if kind == "final" or reach > s.asked_final: s.whole = None
                        elif s.whole is None and s.final and s.final == s.asked_final: s.whole = {k: getattr(s, k) for k in ("text", "v", "at", "clip", "used", "rv", "cl", "kept")}
                        s.took, s.text, s.v, s.at, s.clip = n, text, v or s.v, upto, a
                        s.used, s.rv, s.cl, s.checked = used, rv or v, b, check
                        if kind == "final": s.final = max(s.final, upto)   # an early look may have reached further meanwhile
                        elif reach > s.asked_final: s.asked_final = s.final = reach
                        if (used == "other" or far and len(a) >= 1.5 * SR) and s.first >= self.washed: self.others = max(self.others, upto)   # what is left of the agent's voice isn't company
                        elif used == "clean": self.voice.best = max([self.voice.best] + [c for j, k, c in v or [] if k - j >= 0.8 * SR])
                        if v: s.kept = self.kept(i, upto, v); s.match = self.match(s, v, used)
                        if kind == "early" and (used == "other" or far and not s.fixed): self.strangers(s, i, upto, SR if used == "other" else int(1.5 * SR))
                        elif v and kind == "early": self.crowd(s, every if own else v, used == "clean", i); used != "other" and self.trim(s, i, v, a, used == "clean")
                        if s.head and len(s.fixed) == 0: s.start = max(s.start, s.head)
                        if s.stop != stop0 or own: s.judged = max(s.judged, upto)
                        if own and s.stop is None:
                            s.turned = i + own
                            if s.n > n: s.asked_final = s.final = reach
                        elif own and s.final == 0 and s.stop <= i + own + TAIL * SR: s.asked_final = s.final = s.stop   # their words up to there are what was just written down
                        else: own = 0
                        if own and s.n > n: s.took, s.whole = s.n, None   # a look asked before their end was known would bring the other voice's words back
                self.log.append((kind, round(len(a) / SR, 2), round(time.time() - t0, 2)))
                del self.log[:-50]
            except Exception as e: self.call.note(f"ear {kind}: {type(e).__name__}: {e}"); s.text = s.text or ""; s.final = upto if kind == "final" else s.final
            finally:
                with self.cv: self.busy -= 1; self.cv.notify_all()
        self.pool.submit(go)

    def fade(self, x, n):
        """x up to sample n and a tail that dies away: the end of their last word, not the start of somebody else's."""
        k = int(TAIL * SR); x = x[:n + k].copy(); x[n:] *= self.np.linspace(1, 0, k, dtype=x.dtype)[:max(0, len(x) - n)]; return x

    def two(self, s, i, a, kind):
        """Both copies of a piece of the call that starts at sample i: (the cleaned one or None, the voice check of the usual one or None, that of the
        copy to go by, which one that is, the sound to write down, whether it's nobody they know in both). Not there in time: the usual one, as if there were no other."""
        none = None, None, None, "raw", a, False
        if not self.iso or self.voice.open: return none
        busy = self.voice.company   # then the usual copy has the others' words in it: better wait for the cleaned one, or look at what there is of it
        b = self.iso.get(i, i + len(a), (1.0 if busy else 0.3) if kind == "final" else 0.15, spare=int((0.1 if kind == "final" else 1.0 if busy and len(a) > 2 * SR else 0.3) * SR))
        if b is None or len(b) < HOP: s.late += b is None and self.iso.on(); return none
        m = a[:len(b)] if i < self.washed else self.iso.mic(i, i + len(b)); v = self.voice.look(m)   # the sound it was cleaned from: the plain copy while there is one. Never with the agent's voice in it (wash)
        if not v: return b, v, v, "raw", a, False
        pa = Vad()(m[:len(m) // HOP * HOP]); k = min(max(0, self.washed - i), len(m)) // HOP   # so many steps are the same sound in both, with the agent's voice taken out: the rest says which one to go by
        z = s.final - i if s.final - i >= SR and s.used == "clean" and s.match else len(m)   # their words up to there are written down already: who talks on after them doesn't matter
        if self.timed and not k and s.stop is None and not self.over(s) and isolate.beside(self.np, m[:z], b[:z], pa[:z // HOP], lambda ts: self.score(s, "mic", i, m, ts)):
            with self.cv: s.near = True; s.turned = s.ended = s.asked_final = s.final = 0; s.whole = None
            return none
        w = self.voice.look(b); pb = Vad()(b[:len(b) // HOP * HOP])
        if k:
            tail = lambda v: [(max(0, f - k * HOP), g - k * HOP, c) for f, g, c in v if g > k * HOP]
            alone = not busy and all(c >= SURE or g - f < 0.8 * SR for f, g, c in tail(v))   # nobody but the person in the usual copy: then the cleaned one can only lose them, and end their turn in the middle
            used = "raw" if alone or (pa[k:] > 0.5).sum() * HOP < SR or isolate.pick(self.np, m[k * HOP:], b[k * HOP:], tail(v), tail(w), pa[k:], pb[k:], lambda n: self.voice.bar(n / SR))[0] == "raw" else "clean"
        else: used, got = isolate.pick(self.np, m, b, v, w, pa, pb, lambda n: self.voice.bar(n / SR))
        if used == "clean" and not k and (kind == "early" or s.over) and got["gone"] < isolate.GONE and max(c for *_, c in v + w) < isolate.NOT_CLEAN: used = "other"   # nearly all of it was taken out and what is left only just sounds like them: a TV
        far = not self.voice.theirs(v) and not self.voice.theirs(w, self.voice.floor(True))
        x = self.mend(m, b, pa, pb, v) if used == "clean" else a
        if used == "clean" and busy and not s.begun and not s.fixed and s.stop is None:
            cut = self.begin(m, b, v, w); s.begun = cut > 0 or len(b) - w[0][0] >= 3.5 * SR
            if cut: s.head = i + cut; x = x.copy(); x[:cut] = 0
        return b, v, {"clean": w, "other": [(j, k, 0.0) for j, k, _ in v], "raw": v}[used], used, x, far

    def score(self, s, name, i, x, ts):
        """How much the copy `name` sounds like the person around each of the samples ts of x, which starts at sample i of the call."""
        import speaker
        lo, hi = -(-i // isolate.GRID), (i + len(x) - isolate.WIN) // isolate.GRID; got = s.scores.setdefault(name, {})
        if hi < lo: c = speaker.voices(x, self.voice.ref, [(0, len(x))])[0][2]; return [c] * len(ts)   # shorter than one look
        ks = [min(hi, max(lo, round((i + t - isolate.WIN / 2) / isolate.GRID))) for t in ts]; new = sorted(set(ks) - set(got))
        ps = [(k * isolate.GRID - i, k * isolate.GRID - i + isolate.WIN) for k in new]
        if new: got.update(zip(new, (c for *_, c in speaker.voices(x, self.voice.ref, ps))))
        return [got[k] for k in ks]

    def over(self, s):
        """The agent talks and s hasn't stopped it. Is it the person who wants in? Word by word (among) finds that out too slowly: with a loud TV on, one cut-in in six never got through."""
        return self.agent_talks() and not s.cut

    def among(self, kind, s, i, a, upto, n, part, t0):
        """A look at a turn with somebody close by: which words are the person's? The turn ends where theirs do, whoever talks on. Runs in job()."""
        final = kind == "final"; b = self.iso.get(i, i + len(a), 1.0 if final else 0.3, spare=int((0.1 if final else 1.0) * SR))
        if b is not None and len(b) < HOP: b = None
        if b is None:
            s.late += 1
            if not final and self.iso.on(): return   # in a moment, then
        m = a if b is None else a[:len(b)] if i < self.washed else self.iso.mic(i, i + len(b)); own, rows = [], []
        for name, x in (("clean", b), ("mic", m)):
            said = self.timed(x) if x is not None else []; q = len(said)
            if said and len(x) / SR - said[-1][2] >= 0.3: said.append(("", said[-1][2], len(x) / SR))   # sound at the end that isn't written down yet: they may still be talking
            c = self.score(s, name, i, x, [(f + g) / 2 * SR for _, f, g in said]) if said else []
            said = [(*w, k, name) for w, k in zip(said, c)]; lev = isolate.loud(self.np, m, said); own.append(isolate.theirs(self.np, said[:q], lev[:q])); rows.append((said, own[-1], lev))
        own = isolate.fuller(*own); rv = self.voice.look(m); end = i + len(m); v = []
        with self.cv:
            if self.seg is s and len(s.fixed) == part: own = isolate.still([(w, f - i / SR, g - i / SR, *k) for w, f, g, *k in s.own], own, [w for r in rows for w in r[0]])
            for _, f, g, c, *_ in own:   # their words in stretches, for the voice checks
                f, g = max(0, int(f * SR)), min(len(m), int(g * SR))
                if v and f - v[-1][1] < 0.6 * SR: v[-1] = (v[-1][0], g, max(c, v[-1][2]))
                else: v.append((f, g, c))
            if self.seg is s and len(s.fixed) == part and n > s.took:
                s.took, s.text, s.v, s.at, s.clip, s.rv, s.cl, s.checked = n, " ".join(w for w, *_ in own), v, end, m, rv, b, True
                s.used, s.match, s.whole = "clean" if own else "other", bool(own or s.fixed), None
                s.mine = s.ended = min(end, i + int((own[-1][2] + 0.15) * SR)) if own else 0   # a word's end is only known roughly
                s.maybe = i + int(max(isolate.maybe(self.np, *row, own[-1][2]) for row in rows) * SR) if own else 0
                s.judged = max(s.judged, end); self.others = max(self.others, end); s.own = [(w, f + i / SR, g + i / SR, *k) for w, f, g, *k in own]
                if final: s.final = max(s.final, upto); s.asked_final = max(s.asked_final, s.final)
                if own and end - s.mine >= TAIL * SR > 0 and end > s.asked_final: s.asked_final = s.final = end   # nothing of theirs is missing: no need for another look
                if not own: self.strangers(s, i, end, 2 * SR)
                elif not s.fixed:   # the others' words in front needn't be written down again; but never past a word that was theirs in an earlier look
                    s.since = min(s.since or i + v[0][0], i + v[0][0])
                    if s.since - i >= 2.5 * SR: s.start = max(s.start, s.since - SR)
        self.log.append((kind, round(len(a) / SR, 2), round(time.time() - t0, 2)))

    def begin(self, m, b, v, w):
        """Where the person's own words start in the cleaned copy b, less a moment, when a TV was on before them: what is in front, however faint, can get
        written down in place of theirs. 0: nothing in front, or not sure. v, w: the voice checks of the usual copy m and of b."""
        np = self.np; n, h, best = int(0.8 * SR), SR // 4, max((c for *_, c in w), default=0)
        if best < 0.35: return 0
        i = w[0][0]; cut, front = (i - h, [(0, i)]) if i >= 0.6 * SR and w[0][2] >= 0.5 * best else (0, [])   # no speech in front in the cleaned copy
        ps = [(k, k + n) for k in range(i, min(len(b) - n, i + 3 * SR) + 1, h)]
        lev = [10 * math.log10(float(np.percentile((b[k:e].reshape(-1, SR // 10) ** 2).mean(1), 75)) + 1e-9) for k, e in ps]
        if len(ps) > 2 and max(lev) >= lev[0] + 6:   # one stretch, but it gets louder: is the first of it somebody else?
            c = [x for *_, x in self.voice.look(b, ps)]; best = max(c + [best]); k = next((k for k, x in enumerate(c) if x >= max(0.25, 0.5 * best)), 0)
            low = [q for q, x in zip(lev[:k], c) if x <= 0.4 * best]; top = max(lev[k:k + 2])
            if low and c[0] <= 0.4 * best and top >= low[0] + 6:
                r = [x for *_, x in self.voice.look(m, ps[:k])]
                if all(x < 0.25 or x <= y + 0.08 for x, y in zip(r, c)):   # else the usual copy hears them earlier: the cleaned one lost them there
                    return ps[k][0] + (SR // 5 if top >= max(low) + 6 and max(r) < 0.25 else 0)   # the piece before it may have their first word in it already: leave that whole
        return cut if front and max(x for *_, x in self.voice.look(m, front)) < 0.25 else 0

    def mend(self, a, b, pa, pb, v):
        """The cleaned copy can lose the person for a second or two. Where it is quiet and the usual one still hears them, their words come from the
        usual one. pa, pb: how much each step is speech; v: the voice check of the usual one."""
        x, k, gaps, near, best = b, None, [], SR // 2 // HOP, max(c for *_, c in v)
        mine = lambda look: [(f, g) for f, g, c in look if c >= max(self.voice.bar((g - f) / SR), 0.5 * best)]
        n = min(len(pa), len(pb), len(a) // HOP); on = self.np.asarray(pb[:n]) > 0.5; lev = lambda y: (y[:n * HOP].reshape(n, HOP) ** 2).sum(1) + 1e-9
        alone = len(mine(v)) == len(v) and on.any() and self.np.median(lev(a - b)[on] / lev(a)[on]) < 0.05   # where it has the person, it took next to nothing out
        for j, p in enumerate(list(pb) + [1]):
            if p < 0.35: k = j if k is None else k
            elif k is not None:
                if j - k > 2 and sum(q > 0.5 for q in pa[k:j]) > 2: gaps.append((k, j))
                k = None
        for k, j in gaps:
            if (j - k) * HOP < 0.5 * SR: continue
            look = self.voice.look(a[k * HOP:j * HOP]); own = [(k * HOP + f, k * HOP + g) for f, g in mine(look)]
            if own and alone and len(own) == len(look):   # nobody else in the whole turn: the words at both edges too, and the holes just before and after, where it was already losing them
                for f, g in reversed(gaps): k = f if f < k <= g + near else k
                for f, g in gaps: j = g if j < g and f - near <= j else j
                own = [(max(0, k * HOP - SR // 4), j * HOP + SR // 4)]
            for f, g in own: x = b.copy() if x is b else x; x[f:g] = a[f:g]
        return x

    def pause(self, s, t, now):
        """How long it has to be quiet after t before it is their turn's end: longer while words come that could be theirs too, with somebody close by."""
        return pause(t) + (UNSURE if s.near and s.maybe and now - s.maybe < UNSURE * SR else 0)

    def last(self, s, now):
        """(where the person's voice ended so far, how long it has been quiet since, in seconds). While somebody else talks on in the mic, the cleaned copy
        says it. Not where it lost the person, and not once the mic is quiet too: a turn that waits for the cleaned copy then would never end."""
        if s.near:
            if s.mine and s.stop is None and s.last - s.mine > BESIDE * SR: return s.mine, ((now if s.at >= s.last else s.at) - s.mine) / SR   # silent only as far as somebody looked
            return s.last, (now - s.last) / SR
        if s.used == "clean" and s.text is not None and s.stop is None:
            end, upto = self.iso.last(s.start, ON, OFF)
            if end and s.turned: end = min(end, s.turned)
            if end and s.last - end > BESIDE * SR and end > s.lost and (s.ended >= end or now - s.last < 2 * BESIDE * SR): return end, (upto - end) / SR
        return s.last, (now - s.last) / SR

    def after(self, s, end, now):
        """The cleaned copy has been quiet since `end`. It can lose the person for a second, so the usual one must agree that what it still hears isn't them."""
        s.asked_end = now; self.asking = True; a = self.clip(end + SR // 10, now); best = max((x for *_, x in s.rv), default=0)
        def go():
            try: v = self.voice.look(a); them = max([x for i, j, x in v if x >= max(self.voice.bar((j - i) / SR), 0.5 * best, HI if self.voice.company else 0)], default=0)
            except Exception as e: v, them = [], 1; self.call.note(f"ear after: {type(e).__name__}: {e}")
            with self.cv:
                self.asking = False
                s.losing = s.losing + 1 if them else 0
                if them >= SURE or s.losing > 1: s.lost = end
                elif not them and (v or len(a) >= 1.5 * SR): s.ended, s.judged = end, now; self.others = max(self.others, now)   # no voice at all in a moment this short: ask again
        self.side.submit(go)

    def turn(self, s, now):
        """The cleaned copy can let a TV through for some seconds once the person is silent, as if that were the voice to keep. So while it isn't quiet,
        look at its last 3 s again and again: whose voice is the newest?"""
        s.asked_turn = now; self.turning = True; i = max(s.start, now - 3 * SR); best = max((x for *_, x in s.v), default=0)
        def go():
            end = None
            try:
                a = self.iso.get(i, now, 0.1, spare=SR // 5)
                if a is not None and len(a) >= SR: end = self.voice.turned(a, self.voice.look(a), best)
            except Exception as e: self.call.note(f"ear turn: {type(e).__name__}: {e}")
            with self.cv:
                self.turning = False
                if end: s.judged = now; self.others = max(self.others, now)
                if end is not None and not (end and s.turned and abs(i + end - s.turned) < BESIDE * SR):
                    s.turned = end and i + end
                    if end and abs(s.turned - s.final) <= TAIL * SR: s.turned = s.final   # their words up to there are written down
                    elif end and s.final > s.turned: s.final, s.whole = 0, None   # what was written down has the other voice in it
                    if end and s.asked_final > s.turned + TAIL * SR: s.asked_final = s.final   # and so would a look that is under way
        self.side.submit(go)

    def trim(self, s, i, v, a, clean):
        """Somebody else before the person's first word: a TV, or a person beside them. Later looks leave it out: they stay quick, and its words don't slip in.
        a: the usual copy. Somebody close by can score over half of what the person does; then they must be quieter too."""
        j0, k0, best = max(v, key=lambda z: z[2])
        if s.fixed or s.stop is not None or best < 2 * HI: return
        lev = lambda j, k: 10 * math.log10(float((a[j:k] ** 2).mean()) + 1e-9)
        beside = lambda j, k, c: c < FRONT[0] * best and k - j >= SR and lev(j, k) < lev(j0, k0) - FRONT[1]
        first = next(j for j, k, c in v if (not clean or c >= max(self.voice.bar((k - j) / SR), 0.5 * best)) and not beside(j, k, c))
        if first >= 2.5 * SR: s.start = max(s.start, i + first - SR)

    def crowd(self, s, v, clean=False, i=None):
        """Someone else talks on without a pause (a TV, a person nearby). After the person: their turn ends where their voice did. Without
        them: forget what was said so far, so that the person is heard quickly when they do speak."""
        if self.voice.open: return
        end, other = self.voice.split(v, clean)
        if end is not None and other >= (1.0 if clean else 1.5): s.stop = s.last = (s.start if i is None else i) + end; s.asked_final = s.final = 0; s.whole = None
        elif end is None and (sum(j - i for i, j, _ in v) / SR if self.voice.company else other) >= 4 and not s.fixed: s.start = max(s.start, self.seen * HOP - int(1.5 * SR)); s.took = s.n; s.text, s.v, s.match, s.whole = "", [], False, None

    def strangers(self, s, i, upto, tail):
        """Both copies agree that all of it since sample i is somebody else. After the person's settled words: their turn ended there. Before they said
        anything: keep only the tail, or the words of a TV that was already on would be written down in place of theirs, and every look would take longer."""
        if s.fixed:
            if upto - i >= pause(s.fixed[-1]) * SR: s.stop = s.last = s.asked_final = s.final = i; s.took, s.clip, s.rv, s.whole = s.n, None, [], None
        elif upto - i >= 2 * SR: s.start = max(s.start, upto - tail); s.took = s.n; s.text, s.v, s.match, s.whole = "", [], False, None

    def tick(self, flush):
        s, c = self.seg, self.call
        if s is None: return
        now = self.seen * HOP; self.voice.company = now - self.others < 30 * SR; last, quiet = self.last(s, now); said = s.voiced * HOP / SR
        gone = flush or time.time() - self.got_at > GONE
        if quiet < 0.3 and self.talking(): c.voice_at = time.time()
        over = s.over or self.agent_talks()
        if over and self.agent_talks() and said >= 0.2 and not s.ducked and not s.cut and not s.eased: s.ducked = True; c.emit("duck")
        if s.ducked and not s.cut and s.match is False: s.ducked, s.eased = False, True; c.emit("unduck")   # someone else: no need to hear the agent softly until they're done
        if s.guess and last > s.guess + 0.15 * SR: s.guess = 0; s.wrong += 1; c.unguess()   # they went on
        if s.text is not None and s.at > s.start: self.look(s, over, said)
        if self.seg is not s: return
        if last < s.last and s.ended < last and not self.asking and quiet >= pause(s.text) - 0.15 and now - max(s.asked_end, last) >= 0.3 * SR: self.after(s, last, now)
        if s.used == "clean" and not s.near and s.text is not None and s.stop is None and not self.turning and now - s.last < READY * SR and now - s.asked_turn >= 0.3 * SR: self.turn(s, now)
        if (quiet >= READY or gone) and s.asked_final < last and not (self.busy and last < s.last and s.asked >= last + 2 * TAIL * SR): return self.job("final", s, last)
        more = s.near and s.mine and s.at < s.last   # somebody else talks on: is it still not them?
        due = s.asked < s.mine + (self.pause(s, s.text, now) + READY) * SR <= now if more else False   # their turn is over if they said nothing up to here
        said_all = more and s.asked_final == s.final >= last and quiet >= self.pause(s, " ".join(s.fixed + [s.text or ""]).strip(), now)   # their turn looks over
        if (quiet < (READY if over else HOLD) or more) and not self.busy and not said_all and (due or now - max(s.asked, s.start + PRE) >= (0.35 if over and not s.cut else 0.5 if more else EARLY) * SR): return self.job("early", s, now)
        if s.asked_final == s.final >= last:   # the words are ready for all that was said
            if s.whole: vars(s).update(s.whole); s.whole = None
            t = " ".join(s.fixed + [s.text or ""]).strip(); beside = last < s.last
            if gone or s.stop or not words(t) or quiet >= self.pause(s, t, now) and (not beside or s.ended >= last) and not (said_all and self.busy):
                s.last = last; return self.finish(s, t)   # but not while a look at newer sound is still on its way: they may have gone on in it
            if not s.guess and s.wrong < GUESSES and words(t)[-1] not in HANG and (s.cut or not self.agent_talks()) and not self.why(s, t) and c.guess(t, cut=s.cut): s.guess, s.told = last, t
            if (last - s.start) / SR >= FIX and quiet >= 0.3: self.fix(s)
        elif (now - s.start) / SR >= LONG and s.at > s.start and not self.busy: self.fix(s)

    def fix(self, s):
        """A long turn's first part is settled; the turn goes on."""
        if words(s.text): s.fixed.append(s.text.strip())
        s.seen += [(j - i, x) for i, j, x in s.v]; s.start = s.at; s.text, s.v, s.whole, s.mine, s.maybe, s.own = None, [], None, 0, 0, []

    def look(self, s, over, said):
        """New words: show them, and decide whether they stop the agent."""
        t = " ".join(s.fixed + [s.text or ""]).strip(); c = self.call
        show = t if s.match is not False else ""   # someone else's words don't show up as theirs
        if show != c.partial and (words(show) or not show): c.partial = show; c.emit("partial", text=show)
        if not over or s.cut or not self.agent_talks(): return
        w = words(t)
        if not w or nod(t) or self.own(s, t): return
        strong = w[0] in STOP or len(w) >= 2
        if strong and said >= 0.35 and s.checked and self.voice.theirs(s.v, CUT_STOP if w[0] in STOP else CUT): s.cut = True; c.cut_in()

    def own(self, s, t):
        """The agent's own voice, unless the voice check knows better: people do repeat its words."""
        return echo(t, self.call.spoken) and not any(x >= SURE for *_, x in s.v)

    def match(self, s, v, used):
        """Does the turn sound like the person? What the cleaning left of the agent's voice has to sound far more like them than the rest."""
        least = CUT if s.kept < LEFT else 0
        return self.voice.theirs(v, max(least, self.voice.floor(used == "clean"))) or any(x >= max(least, self.voice.bar(n / SR)) for n, x in s.seen)

    def kept(self, i, upto, v):
        """On loudspeakers, for a turn all said while the agent spoke: how much louder or quieter (dB) the speech v found in the sound since sample i is than
        in the plain copy, which has the agent's voice in it too. 0 for any other turn."""
        k = self.washed - i
        if not v or k <= 0 or v[-1][1] > k + SR // 10: return 0
        a, b = self.clip(i, upto), self.iso.mic(i, upto); n = min(len(a), len(b), k); e = lambda x: sum(float((x[f:min(g, n)] ** 2).sum()) for f, g, _ in v) + 1e-9
        return 10 * math.log10(e(a) / e(b))

    def why(self, s, text):
        """Why this isn't the person's turn, or None when it is."""
        if not words(text): return "another voice" if s.used == "other" else "no words"
        if s.over and self.own(s, text): return "the agent's own voice"
        if not self.match(s, s.v, s.used): return "another voice"
        if s.over and not s.cut and nod(text): return "a nod"

    def finish(self, s, text):
        """The turn is over: theirs, or something to ignore."""
        c = self.call; c.partial = ""
        quiet = (self.seen * HOP - s.last) / SR
        v, why = s.v, self.why(s, text)
        if why and s.told and s.used != "other": text, why = s.told, None   # these words did count
        elif why and s.guess: s.guess = 0; c.unguess()   # both copies agree by now that it was somebody else
        wet = s.first < self.washed   # said over the agent, on loudspeakers: not how they sound on this mic
        if why in (None, "another voice") and s.clip is not None and not wet:
            # Both copies agree that it's somebody else: that ends the check slowly, so nobody is locked out, and not at all while a voice goes on and on. That is a TV: a person waits for an answer
            half = s.used == "other" and not self.voice.theirs(s.rv); busy = sum(self.loud) > 0.5 * self.loud.maxlen
            self.voice.learn(s.clip, s.rv, why is None, counts=0 if s.over or half and busy else 0.5 * (s.voiced * HOP >= SR) if half else len(words(text)) >= 3 or s.used == "other")
        if why is None and s.near: self.voice.sure |= max((x for *_, x in v), default=0) >= SURE   # recognised between the others' words
        best = max([x for *_, x in v] + [x for _, x in s.seen], default=None)
        print(f"phone: call {c.id} heard {len(words(text))} words in {(s.last - s.first) / SR:.1f}s, waited {quiet:.2f}s"
              + (f", voice {best:.2f}" if best is not None else "") + (", the agent's voice taken out" if wet else ", other voices taken out" if s.used == "clean" else "")
              + (f", cleaned copy {s.late}x not there in time" if s.late else "") + (f": ignored ({why})" if why else ""), flush=True)
        if s.clip is not None and (why == "another voice" or why == "no words" and s.voiced * HOP > 1.5 * SR):   # kept on this machine only, to tune on
            try: c.keep(s.clip)
            except Exception as e: c.note(f"keep: {e}")
        try:
            if why: c.emit("partial", text=""); c.carry_on(cut=s.cut, ducked=s.ducked)
            else: c.last = time.time(); c.at("turn over"); c.stopped = self.got_at - (self.have - s.last) / SR; c.take_turn(text, cut=s.cut, told=bool(s.guess) and words(text) == words(s.told))
        finally:
            self.seg = self.pfrom = None   # last: until then the mouth waits, so the next line can't slip out ahead of this
            if s.last < s.judged < self.on - 3 * HOP:   # a voice nobody has looked at yet, since the look that ended the turn: it can be theirs again
                n = self.seg = Seg(max(self.base, s.judged - PRE), self.on); n.voiced, n.over, n.near = (self.on - s.judged) // HOP, self.agent_talks(), s.near
        if why is None and self.iso and not s.plain and s.clip is not None and not wet: self.sample(s)   # after the turn is passed on: the answer comes first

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
                try: self.made = (x, self.call.sound(x)); self.call.at("sound made")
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
