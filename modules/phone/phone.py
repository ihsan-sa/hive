#!/usr/bin/env python3
"""phone: talk to Hive by voice. Everything that hears or speaks runs on this machine. On a call from the dashboard the page streams the
mic and talk.py listens as it comes in (Parakeet, on the CPU). Study calls, dictation and a real phone line send whole turns to
faster-whisper: on the GPU when there is one with CUDA, else on the CPU with a smaller model. The voice is Kokoro.

  phone setup                      build the speech environment, download the models (about 1.8 GB on the CPU, 7 GB with an NVIDIA GPU), start hive-phone.service

  phone serve                      the call service on ~/.hive/phone.sock (hive-phone.service); the dash proxies /api/phone/*
  phone answer CALL                an agent called by name picks up the call itself (the board post says so)
  phone talk CALL TEXT             say TEXT on the call, then wait for the person's reply and print it
  phone listen CALL                wait for the person's next words without speaking
  phone hangup CALL [TEXT]         say goodbye and end the call
  phone transfer AGENT [--why W]   from inside a call: hold music, then AGENT is summoned
  phone ring [--why W]             from any agent: ring the person; when they answer, you're summoned to pick up
                                   (with the sandbox on, an agent can use answer, talk, listen, hangup and transfer, each only on its own call)
  phone calls                      what's live ("study": how many study calls are on; the list leaves those out)
  phone enroll [FILE...]           learn the person's voice from saved call turns and memos, so a nearby talker gets muted
  phone say TEXT [-o FILE]         speak TEXT to a wav file, as a test of the voice

Calling Hive starts a new agent in a new thread for the call, like any other agent (it shows in the agent view and the
thread list). A transfer back to Hive gets the receptionist: a brain, `claude -p` in stream-json mode, speaking sentence by
sentence as its text streams. Calling an agent (or a transfer, or an answered ring) reaches that agent itself: a board post from `phone`
wakes or interrupts it, it runs `phone answer` and talks from its own session while its other work waits, and the
person hears hold music meanwhile. If it hasn't picked up in SUMMON_S the person hears "still here"; after SUMMON_LONG_S the phone leaves a board note and ends the call. No copy of the agent ever answers. Calling a
thread starts a new agent on it the same way. The transcript goes on the board when the call ends.
"""
import base64, io, json, os, re, secrets, shutil, signal, subprocess, sys, threading, time, uuid, wave
import http.client, socket, socketserver
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlparse, parse_qs
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import isolate as cleaner   # takes other people and TVs out of a call (isolate() further down is something else: it cleans up a dictated note)
import study   # the study call's tutor (projects/study-call/DESIGN.md)
import talk    # live talk: hearing the person while they speak, and stopping for them
import warm    # keeps the program code in memory between calls

HOME = Path.home()
MOD = Path(__file__).resolve().parent
LOG = HOME / "log.jsonl"
STATE = HOME / ".hive"
RUN, SESSIONS = HOME / "run", HOME / "sessions"
# A Unix socket in this account's own state dir, not a loopback port: any account on the machine can open loopback, and
# a call here can put words in the person's mouth to an agent. Only this account can open the socket.
SOCK = Path(os.environ.get("PHONE_SOCK") or STATE / "phone.sock")
VOICE = os.environ.get("PHONE_VOICE", "af_heart")
BRAIN_MODEL = os.environ.get("PHONE_MODEL", "sonnet")
BRAIN_EFFORT = os.environ.get("PHONE_EFFORT", "low")   # above low it often thinks before it speaks, and they hear nothing meanwhile; empty: claude's own default
# A sentence, not a word list: a bare list of terms as the prompt makes Whisper cut speech short ("Hi, there.").
RING_TTL = 600
SUMMON_S = int(os.environ.get("PHONE_SUMMON_S", "20"))   # then the person hears "still here"; no copy ever answers a named agent's call
SUMMON_LONG_S = int(os.environ.get("PHONE_SUMMON_LONG_S", "240"))   # then the phone says nobody came, leaves a board note and ends the call
FILLER_S = 6                                            # the agent on the line says "one sec" after this much silence
RECEPTION_NAMES = ("hive", "phone", "reception")

SPEAK_RULES = """You are on a live voice call with the person who runs the Hive. Everything you write is spoken aloud by a
text-to-speech voice, sentence by sentence, as you write it. So:
- Talk like a person on the phone: short, warm, natural sentences. One to three sentences a turn unless asked for more.
- No markdown, lists, code, file paths, ids, URLs or symbols. Say numbers and names the way you'd say them aloud.
- Never read out command output. Sum it up in a sentence.
- Don't announce tool use or add filler ("let me check", "one sec", "sure thing"): run the tool silently, then say what you found.
- Start with a whole sentence of two to four words that is already part of the answer: "It's yellow.", "Quarter past ten.", "The stepper, I'd say."
  Do it for a long answer or a story too: "The wings do it.", "It started in a garage." Then go on as usual. They hear it while you write the rest,
  and a long first sentence is silence to them. No filler, and don't say their question back.
- The person can cut you off. Then their words come with a note, in [brackets], of how far they heard you. Answer what they said now; pick
  your old point up again only if it still matters. The same goes for a turn that carries on from their last one: answer the two as one.
- What you hear comes from speech recognition and may have small errors. Read a word that sounds alike by what fits the
  conversation and the Hive's own terms (a queue, not a cue; Claude, not clawed). Someone nearby may get transcribed too: if part of a
  turn doesn't fit, don't act on it. Guess sensibly, ask only if it matters.
- You have your full tools (Bash, hive, kb, files). Small things you can do during the call; for real work, post a
  brief on the board (hive post, quoted heredoc) to the agent who owns it or to a new one, and tell the person you did.
- Keep turns quick: anything you do mid-call (a post, asking another agent on the board and waiting for its answer,
  a short script) should take under a minute. One voice per call: bring other agents in by asking them and relaying.
- `phone transfer NAME --why "..."` puts the person through to another agent (they hear hold music, then that agent
  picks up). Use `hive who`, `hive search` and `hive read` to find who is working on something. After you run it, say
  nothing more: your part of the call is over.
- When the person says goodbye, say a short goodbye back.
"""

# The agent a call without a name starts. It picks up at once, so the person never waits for a run to be started for them.
NEW_AGENT = """
You are agent {name}, a new agent of the Hive, and this call is your first contact with the person. {about}
Do what they ask, as on any task. When the call ends you get its transcript on the board and can carry on there, so on the call say what
you'll do and do only the quick part."""

# Said the moment a call opens, in the agent's voice, from sound made when the service started: claude itself takes 1 s to start, and now and
# then 5 (README, "Saying hello"). The agent gets GREETED as its first message, so it starts and reads its rules while the hello plays.
HELLO = "Hi, what can I do for you?"
GREETED = f'''[phone] The person is on the line. You picked up and they are hearing you say: "{HELLO}" Answer this message with only "ok": they don't hear it. What they say comes next.'''

RECEPTION = SPEAK_RULES + """
You are Hive itself answering the phone: the front desk of the Hive. You can answer questions about what's going on
(hive read --since 2h, hive who, hive asks list, kb find), take requests and put them on the board, or patch the person
through to whoever is working on something. Start by greeting them in a few words, e.g. "Hey, it's the Hive. What's up?"
"""

# G1d: added to a brain's prompt, and printed by `phone answer`, on a limited sign-in's call. It may be someone the person lets use
# Hive or the person on a sign-in that has lapsed to limited; either way the call gets what a limited sign-in gets.
LIMITED_CALL = """This caller is on a limited sign-in: someone the person lets use the Hive, or the person on a sign-in that has lapsed.
Where these rules say the person, read the caller. Tell them nothing the person keeps private (their saved facts, mail, money,
contacts), and don't change settings, spend, or sign in to anything for them."""

# --------------------------------------------------------------------------------------------------- speech models

_stt = _tts = _hint = None
_beam = 5   # finals get beam search on a GPU; on the CPU greedy decoding, three times faster
LOOK_END = 0.05   # s of quiet a look must end with before its words stand for the final's (_in_look)
LOOK_OFF = 0.20   # how far a look's cleaned sound may be from the final's, as a part of its energy, and still count as the same (_in_look)
_mlock = threading.Lock()
_voice = ThreadPoolExecutor(1, thread_name_prefix="voice")   # makes every sentence, one after the other. Always the same thread: the part of Kokoro that turns
                                                             # letters into sounds (espeak) is set up again in each new thread, 0.04 s on a free machine and 0.5 s on a busy one
_loaded = False


def _preload_cuda():
    """ctranslate2 wants cuBLAS 12 and cuDNN 9; onnxruntime-gpu brings its own. Load the cu12 wheels first, globally."""
    import ctypes, glob
    root = next(iter((MOD / ".venv" / "lib").glob("python*/site-packages/nvidia")), None)
    if not root: return
    libs = sorted(glob.glob(str(root / "cublas/lib/libcublas*.so.12")), reverse=True) + glob.glob(str(root / "cudnn/lib/libcudnn*.so.9"))
    for p in libs:
        try: ctypes.CDLL(p, mode=ctypes.RTLD_GLOBAL)
        except OSError: pass


STT_GPU, STT_CPU = "faster-whisper-large-v3-turbo", "faster-distil-whisper-small.en"
STT_OLD = "faster-distil-whisper-medium.en"   # the GPU model before turbo; still used if it's what is here
STT_REPO = {STT_GPU: "mobiuslabsgmbh/faster-whisper-large-v3-turbo", STT_CPU: f"Systran/{STT_CPU}"}
# Words recognition gets wrong without a hint. Passed as hotwords, which apply to every 30 s window; initial_prompt with
# condition_on_previous_text=False reaches only the first. Distil models can't take either: they return nothing.
STT_HINT = os.environ.get("PHONE_STT_HINT", "Hive, Hive, the board, warden, rootwarden, keeper, Claude, Claude Code, Codex, Fable, Sonnet, Opus, Haiku, Whisper, Kokoro, GPU, PCB, FPGA, SPICE, Verilog, PLL, BOM, DRC, LVS, KiCad, Gerbers, JLCPCB, Bambu, Tiny Tapeout, Digi-Key, Telnyx, OpenRouter, GitHub, kb.")
SPK_URL = "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx"
KOKORO = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"


def cuda():
    """True when ctranslate2 sees a CUDA GPU (PHONE_DEVICE=cpu forces the CPU)."""
    if os.environ.get("PHONE_DEVICE") == "cpu": return False
    try:
        import ctranslate2
        return ctranslate2.get_cuda_device_count() > 0
    except Exception: return False


def stt_dir(gpu):
    """The recognition model to load: PHONE_STT_MODEL, else turbo on a GPU and small distil on the CPU, else whichever is here."""
    names = [os.environ.get("PHONE_STT_MODEL")] + ([STT_GPU, STT_OLD, STT_CPU] if gpu else [STT_CPU, STT_OLD, STT_GPU])
    for n in filter(None, names):
        if (MOD / "models" / n).is_dir(): return MOD / "models" / n
    raise SystemExit(f"phone: no speech model in {MOD / 'models'}; run: phone setup")


def whole(p):
    """A model file or folder is here and holds something. A machine that died mid-setup leaves files with their name and no content."""
    if p.is_dir(): return not any(f.is_file() and not f.stat().st_size and f.suffix not in (".lock", ".incomplete") for f in p.rglob("*"))
    return p.is_file() and p.stat().st_size > 0


def keep(part, final):
    """Give a finished download its name, once it is on the disk."""
    os.sync()
    if final.is_dir(): shutil.rmtree(final)
    part.rename(final)


def setup():
    """Build .venv, download the models, then install and start the service. Safe to rerun."""
    gpu = bool(shutil.which("nvidia-smi")) and subprocess.run(["nvidia-smi", "-L"], capture_output=True).returncode == 0
    venv, py = MOD / ".venv", MOD / ".venv/bin/python"
    uv = shutil.which("uv")
    def run(argv): print("+", " ".join(argv), flush=True); subprocess.run(argv, check=True)
    if not py.exists() or (not uv and subprocess.run([str(py), "-m", "pip", "--version"], capture_output=True).returncode):   # a failed build leaves a .venv with no pip: start it again, or a rerun would skip this
        shutil.rmtree(venv, ignore_errors=True)
        try: run([uv, "venv", "-q", str(venv)] if uv else [getattr(sys, "_base_executable", sys.executable), "-m", "venv", str(venv)])
        except subprocess.CalledProcessError:
            shutil.rmtree(venv, ignore_errors=True); sys.exit("phone: couldn't make a Python environment: install python3-venv (apt install python3-venv) or uv, then rerun phone setup")
    pkgs = ["faster-whisper", "huggingface_hub", "numpy", "onnx-asr>=0.13"] + (["kokoro-onnx[gpu]", "nvidia-cublas-cu12", "nvidia-cudnn-cu12==9.*"] if gpu else ["kokoro-onnx"])
    run([uv, "pip", "install", "-q", "--python", str(py)] + pkgs if uv else [str(py), "-m", "pip", "install", "-q"] + pkgs)
    os.sync()
    m = MOD / "models"; m.mkdir(exist_ok=True)
    for f in ("kokoro-v1.0.onnx", "voices-v1.0.bin"):
        if not whole(m / f): run(["curl", "-fsSL", "--retry", "3", "-o", str(m / f) + ".part", KOKORO + f]); keep(m / (f + ".part"), m / f)
    if not whole(m / "speaker-campplus.onnx"):
        run(["curl", "-fsSL", "--retry", "3", "-o", str(m / "speaker-campplus.onnx.part"), SPK_URL]); keep(m / "speaker-campplus.onnx.part", m / "speaker-campplus.onnx")
    if (MOD / "speaker.py").exists() and not all(whole(m / cleaner.DIR / f) for f in cleaner.FILES):   # of no use without the voice check
        (m / cleaner.DIR).mkdir(exist_ok=True)
        for f, src in cleaner.FILES.items(): run(["curl", "-fsSL", "--retry", "3", "-o", str(m / cleaner.DIR / f) + ".part", f"https://huggingface.co/{cleaner.REPO}/resolve/{cleaner.REVISION}/{src}"]); keep(m / cleaner.DIR / (f + ".part"), m / cleaner.DIR / f)
    for n in [STT_GPU if gpu else STT_CPU, talk.ASR]:   # a download cut off by a dead machine would be taken up from its empty files
        if (m / (n + ".part")).is_dir() and not whole(m / (n + ".part")): shutil.rmtree(m / (n + ".part"))
    for n in ([STT_GPU] if gpu else [STT_CPU]):
        if not (m / n).is_dir() or not whole(m / n): run([str(py), "-c", f"from huggingface_hub import snapshot_download as d; d('{STT_REPO[n]}', local_dir={str(m / (n + '.part'))!r})"]); keep(m / (n + ".part"), m / n)
    if not (m / talk.ASR).is_dir() or not whole(m / talk.ASR):
        run([str(py), "-c", f"from huggingface_hub import snapshot_download as d; d('{talk.ASR_REPO}', local_dir={str(m / (talk.ASR + '.part'))!r}, allow_patterns={talk.ASR_FILES!r})"]); keep(m / (talk.ASR + ".part"), m / talk.ASR)
    print(f"phone: speech ready for the {'GPU' if gpu else 'CPU'}", flush=True)
    unit = MOD / "hive-phone.service"
    if not shutil.which("systemctl"): print(f"No systemd here: run {py} {MOD / 'phone.py'} serve yourself, and keep it running."); return
    u = HOME / ".config/systemd/user"; u.mkdir(parents=True, exist_ok=True)
    (u / unit.name).unlink(missing_ok=True)
    if (HOME / ".hive-account").exists(): (u / unit.name).write_text(unit.read_text().replace("%h", str(HOME)))   # a Hive in a folder of someone's account: %h would be the account's home, not this folder
    else: (u / unit.name).symlink_to(unit)
    dash = u / "hive-dash.service.d/local.conf"   # the install's PATH (where claude is) and env file, as the other services get them
    if dash.exists(): (u / f"{unit.name}.d").mkdir(exist_ok=True); shutil.copy(dash, u / f"{unit.name}.d/local.conf")
    run(["systemctl", "--user", "daemon-reload"]); run(["systemctl", "--user", "enable", "--now", unit.name]); run(["systemctl", "--user", "restart", unit.name])
    print("The Call button shows in the dashboard once the models have loaded (under a minute; reload the page).")


def memos():
    """The person's own voice memos. A test browser posts as person-test, and other people and agents attach sound too: 14 of the 23 voice files here on
    2026-12-27 were one agent's test beep. They agree with each other, so enroll would have learned the beep as the person's voice."""
    who = {}
    try:
        for l in open(HOME / "board.jsonl", errors="replace"):
            if '"voice-' not in l and "/voice-" not in l: continue
            try: d = json.loads(l); who[d["id"]] = d.get("from") if d.get("via") != "web-test" else "test"
            except Exception: pass
    except OSError: pass
    return [p for p in sorted((HOME / "files").glob("*/voice-*")) if p.suffix != ".txt" and who.get(p.parent.name, "person") == "person"]


def _clip(p):
    """A saved call turn or a voice memo as sound, its first minute; None when it is too short or too quiet to know a voice by."""
    import numpy as np
    if p.suffix == ".pcm": a = np.fromfile(p, dtype="<i2").astype("float32") / 32768
    else:
        r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(p), "-f", "f32le", "-ac", "1", "-ar", "16000", "-"], capture_output=True)
        a = np.frombuffer(r.stdout, dtype="float32")
    return None if len(a) < 16000 * 3 or np.sqrt((a ** 2).mean()) < 0.01 else a[:16000 * 60]


def _clearest(clips, ref):
    """3 s of the person for the model that takes other voices out of a call (isolate.py), the cut most like them over all their clips: (score,
    sound, name), or None. The cut itself is scored: the loudest 3 s of the clip most like them can be a poor one (0.55 where another clip gave
    0.73). clips: (name, sound). ref: their voice."""
    import numpy as np, speaker
    best = None
    for n, a in clips:
        x = cleaner.sample(np, a, speaker.voices(a, ref))
        c = 0 if x is None else min((c for i, j, c in speaker.voices(x, ref)), default=0)
        if c > (best[0] if best else 0): best = c, x, n
    return best


def first_sample():
    """Make the 3 s a call starts with, when the person's voice was learned but that file isn't there: they enrolled before isolate.py, or it got
    lost. Without it a call can't take anybody out until it has found 3 clean seconds itself: with somebody right beside the person, 170 of 334
    words came through, against 260 with it (20 made-up calls, 2026-12-28). Never during a call, and never over one a call has left."""
    global _used
    import speaker
    try:
        ref = speaker.refs().get("browser")
        if ref is None or cleaner.load() is None or cleaner.saved() is not None: return False
        def clips():
            for p in sorted(TURNS.glob("*.pcm")) + memos():
                while any(not c.ended for c in list(CALLS.values())): time.sleep(0.2)
                a = _clip(p)
                if a is not None: yield p.name, a
        best = _clearest(clips(), ref); _used = time.time()   # so that _trim gives the memory back
        if best is None: print("phone: no 3 s of the person clear enough to start a call with; the first call finds its own", flush=True); return False
        if cleaner.saved() is not None: return False
        cleaner.save(best[1]); print(f"phone: wrote {cleaner.SAMPLE} from {best[2]} ({best[0]:.2f})", flush=True); return True
    except Exception as e: print(f"phone: no voice sample made ({type(e).__name__}: {e})", flush=True); return False


def enroll(paths=None):
    """Learn the person's voice from their own audio, one saved call turn or voice memo at a time; a clip that doesn't match the
    rest is left out. Writes speaker.ENROL with one voice per channel (a phone line changes how a voice scores). Stops with no
    file written if there's too little to go on. With no paths and a voice already learned, saved clips that aren't that voice are left out first:
    a turn is saved when it came out empty, so also when it was a TV or an agent's test call, and 16 of those once outnumbered the person's 13."""
    import numpy as np, speaker, telnyx
    _preload_cuda()
    old = None if paths else speaker.refs().get("browser")   # files named by hand are taken as they are: the way to replace a voice learned wrong
    if not paths:
        paths = sorted(TURNS.glob("*.pcm")) + memos()
    raw = {"browser": [], "line": []}; names = []; clips = []; other = []
    for p in map(Path, paths):
        a = _clip(p)
        if a is None: continue
        e = speaker.embed(a)
        if old is not None and float(e @ old) < speaker.THR: other.append(p.name); continue
        raw["browser"].append(e); raw["line"].append(speaker.embed(telnyx.over_line(a))); names.append(p.name); clips.append(a)
    if other: print(f"left out {len(other)} saved clips that aren't the voice learned before: {other}. If that voice is the wrong one, name the files to learn from.")
    if len(names) < 8: raise SystemExit(f"phone: only {len(names)} usable clips of 3 s or more; talk on a few more calls, or name the files")
    out = {}
    for ch, e in raw.items():
        out[ch], kept = speaker.centroid(e)
        print(f"{ch}: {len(kept)} of {len(e)} clips agree, median score {np.median(np.stack(e)[kept] @ out[ch]):.2f}; left out: {[names[i] for i in range(len(e)) if i not in kept]}")
    speaker.ENROL.parent.mkdir(parents=True, exist_ok=True)
    with open(speaker.ENROL, "wb") as f: np.savez(f, **out)
    best = _clearest(zip(names, clips), out["browser"])   # each call replaces it with its own
    if best: cleaner.save(best[1]); print(f"wrote {cleaner.SAMPLE} from {best[2]} ({best[0]:.2f})")
    print(f"wrote {speaker.ENROL}. To pick it up: systemctl --user restart hive-phone hive-voice, once `phone calls` shows nothing live.")


_used = _trimmed = 0.0
TRIM_AFTER = 60   # seconds without speech work before the freed memory goes back


def _shrink():
    """Have the ONNX models (Kokoro, Parakeet, the voice check) give back the working memory they grew in a call: one tiny run each, with ONNX Runtime's own option for it.
    Without this the service crept from 1,982 MB to 2,316 after one long turn and 2,730 after five; with it, back to 1,955 (CPU, 2026-12-27, k5449)."""
    if not _loaded: return False
    import numpy as np, onnxruntime as ort
    me, whole, opt = threading.get_ident(), ort.InferenceSession.run, ort.RunOptions()
    opt.add_run_config_entry("memory.enable_memory_arena_shrinkage", "cpu:0")
    def run(self, names, feed, options=None): return whole(self, names, feed, opt if threading.get_ident() == me else options)   # a call that starts meanwhile runs as ever
    ort.InferenceSession.run = run
    try:
        _tts.create("Ok.", voice=VOICE, speed=1.0, lang="en-us")
        if talk.ready(): talk.transcribe(np.zeros(16000, np.float32) + 1e-3)
        if cleaner.load(): cleaner.Stream(cleaner.load(), np.zeros(48000, np.float32)).push(np.zeros(2560, np.float32))
        import speaker
        if speaker._sess is not None: speaker._run(np.zeros((1, 100, 80), np.float32))   # nobody enrolled: never loaded; live looks of every length left 58 MB in it (2026-12-28)
    finally: ort.InferenceSession.run = whole
    return True


def _trim(now):
    """Give memory the speech models freed back to the machine, once after each spell of work and never in a call. The models stay
    loaded: glibc otherwise keeps about 1 GB that loading and a long turn left behind (projects/hive-meta/qwait-gates.md, 2026-12-23)."""
    global _trimmed
    if _used <= _trimmed or now - _used < TRIM_AFTER or any(not c.ended for c in list(CALLS.values())): return False
    import ctypes
    _trimmed = now
    try: _shrink()
    except Exception as e: print(f"trim: the models kept their working memory ({e})", flush=True)
    try: ctypes.CDLL("libc.so.6").malloc_trim(0)
    except (OSError, AttributeError): return False   # not glibc
    return True


def models():
    global _stt, _tts, _beam, _hint, _used, _loaded
    _used = time.time()
    if _loaded: return _stt, _tts
    with _mlock:
        if _tts is None:
            _preload_cuda()
            import onnxruntime as ort
            from kokoro_onnx import Kokoro
            from faster_whisper import WhisperModel
            try: ort.preload_dlls()
            except Exception: pass
            o = ort.SessionOptions()
            o.add_session_config_entry("session.intra_op.allow_spinning", "0")   # on a busy CPU its threads used up each other's turns while they waited: at load 70 on 20 cores 6 s of speech took 8.7 s to make, without it 3.9, both at the normal CPUWeight
            s = ort.InferenceSession(str(MOD / "models/kokoro-v1.0.onnx"), o, providers=["CUDAExecutionProvider", "CPUExecutionProvider"])
            _tts = Kokoro.from_session(s, str(MOD / "models/voices-v1.0.bin"))
            gpu = cuda(); _beam = 5 if gpu else 1
            d = stt_dir(gpu); _hint = None if "distil" in d.name else STT_HINT
            _stt = WhisperModel(str(d), device="cuda" if gpu else "cpu", compute_type="float16" if gpu else "int8")
            _voice.submit(_tts.create, "Ready.", voice=VOICE, speed=1.0, lang="en-us").result()  # the first run on the GPU is slow; do it now, not on the call
            _loaded = True
    return _stt, _tts


PLAYBACK_LOG = Path.home() / ".hive" / "phone-playback.jsonl"   # calls whose browser refused the voice's <audio> element
TROUBLE_LOG = Path(os.environ.get("PHONE_TROUBLE") or Path.home() / ".hive" / "phone-trouble.jsonl")   # what a call's page says about its microphone: nothing coming in, not getting through, fine again
PAGE_V = 2   # the oldest call page an ordinary call is taken from (V in dash/web/js/ui/phone.js; raise both). An open tab keeps its old script for days:
             # on 2026-12-25 one from before the live calls threw away all that was said on hold, and the person heard nothing back (12251428abfb)
NO_MIC_S = 8   # not one piece of the mic after this long: the phone says so out loud
SETTINGS = Path.home() / ".hive" / "phone-settings.json"   # the person's call settings, kept on the server (one person per hive)
SPEED_MIN, SPEED_MAX, SPEED_DEFAULT = 0.6, 1.6, 1.05
_sp = (None, SPEED_DEFAULT)


def get_speed():
    """How fast replies are spoken (Kokoro speed). Re-read when the file changes, so a mid-call change applies to the next utterance."""
    global _sp
    try: m = SETTINGS.stat().st_mtime_ns
    except OSError: return SPEED_DEFAULT
    if _sp[0] != m:
        try: v = float(json.loads(SETTINGS.read_text()).get("speed", SPEED_DEFAULT))
        except (OSError, ValueError, TypeError, AttributeError): v = SPEED_DEFAULT
        _sp = (m, min(SPEED_MAX, max(SPEED_MIN, v)) if v == v else SPEED_DEFAULT)
    return _sp[1]


def set_speed(v):
    v = round(min(SPEED_MAX, max(SPEED_MIN, float(v))), 2)
    SETTINGS.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    tmp = SETTINGS.with_suffix(".tmp"); tmp.write_text(json.dumps({"speed": v})); os.replace(tmp, SETTINGS)
    return v


def tts_wav(text, voice=None, speed=None):
    """Text to 24 kHz mono 16-bit wav bytes."""
    import numpy as np
    _, tts = models()
    samples, sr = _voice.submit(tts.create, text, voice=voice or VOICE, speed=speed or get_speed(), lang="en-us").result()
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes()
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(pcm)
    return b.getvalue()


_fixed = {}   # (a line that is always the same, its speed) -> its sound


def fixed_sound(text):
    """(the line as base64 wav, its speed), as Call.sound: made once for each speed."""
    k = text, get_speed()
    if k not in _fixed: _fixed[k] = base64.b64encode(tts_wav(text, speed=k[1])).decode()
    return _fixed[k], k[1]


PRE = os.environ.get("PHONE_PRE", "gate+norm")   # which clean-up stt() runs first; eval/eval.py scores the choices


def _stft(a, n=512, hop=128):
    import numpy as np
    w = np.hanning(n).astype("float32"); a = np.pad(a, (n, n))
    idx = np.arange(0, len(a) - n, hop)[:, None] + np.arange(n)[None]
    return np.fft.rfft(a[idx] * w, axis=1), w, n, hop


def isolate(a, mode):
    """float32 16 kHz speech with room noise, hum and rumble in it -> the same with those turned down. mode is a '+' list of:
    hp (high-pass 90 Hz), gate (spectral subtraction with a Wiener-style floor, noise learned from the quietest frames of this clip),
    norm (loudness to a steady level, never boosting silence), base (nothing)."""
    import numpy as np
    for m in mode.split("+"):
        if m == "hp":
            f = np.fft.rfft(a); fr = np.fft.rfftfreq(len(a), 1 / 16000)
            f *= np.clip((fr - 60) / 40, 0, 1) ** 2; a = np.fft.irfft(f, len(a)).astype("float32")
        elif m == "gate" and len(a) > 4096:
            S, w, n, hop = _stft(a); mag = np.abs(S); pw = mag ** 2
            e = pw.sum(1); q = e <= np.quantile(e, 0.15)               # the quietest frames are the room
            noise = np.sqrt(pw[q].mean(0)) + 1e-9
            snr = np.maximum(mag ** 2 - (1.5 * noise) ** 2, 0) / (mag ** 2 + 1e-12)   # per-bin Wiener-like gain
            g = np.maximum(snr, 0.12) ** 0.7
            g = np.apply_along_axis(lambda r: np.convolve(r, np.ones(3) / 3, "same"), 1, g)   # smooth across frequency: less musical noise
            Y = S * g
            out = np.zeros(len(a) + 2 * n, "float32"); wsum = np.zeros_like(out)
            fr_ = np.fft.irfft(Y, axis=1).astype("float32") * w
            for i in range(len(Y)): out[i * hop:i * hop + n] += fr_[i]; wsum[i * hop:i * hop + n] += w ** 2
            a = (out / np.maximum(wsum, 1e-6))[n:n + len(a)]
        elif m == "norm":
            fl = 512; k = len(a) // fl
            if k:
                r = np.sqrt((a[: k * fl].reshape(k, fl) ** 2).mean(1)); loud = r[r > max(np.quantile(r, 0.5), 1e-4)]
                if len(loud):
                    gain = float(np.clip(0.08 / (np.median(loud) + 1e-9), 0.5, 12)); a = np.clip(a * gain, -1, 1)
    return a.astype("float32")


TURNS = Path(os.environ.get("PHONE_TURNS", HOME / ".hive/phone-turns"))   # not $TMPDIR: the hourly sweep emptied that within a day, so no real call was ever left to tune on


def keep_turn(cid, pcm, tag=""):
    """Empty, long and partly muted turns stay on this machine, private to this account, to look at and to enrol from, the newest 300."""
    d = TURNS; d.mkdir(mode=0o700, parents=True, exist_ok=True)
    (d / f"{tag}{cid}-{int(time.time())}.pcm").write_bytes(pcm)
    for f in sorted(d.glob("*.pcm"), key=lambda f: f.stat().st_mtime)[:-300]: f.unlink(missing_ok=True)


_calls = {}      # a call's id (or its channel, where there is none): what its voice check has seen so far
STALE = 180      # with no call id, a gap this long between turns is a new call
OPEN_AFTER = 30  # seconds into a call, and
OPEN_REJECTS = 3 # whole turns rejected, with no solid match yet, before deciding the enrolled voice doesn't fit this call


_calls_lock = threading.Lock()


def _check(key, now, by_call=True):
    """The voice-check state of a call. Keyed by channel (no call id), a gap of STALE starts a new call; a real call id never resets,
    since a call goes quiet for minutes on hold or while the person listens."""
    with _calls_lock:
        s = _calls.get(key)
        if s is None or (not by_call and now - s["last"] > STALE):
            s = _calls[key] = {"start": now, "last": now, "rejects": 0, "sure": False}
            for k in [k for k, v in list(_calls.items()) if now - v["last"] > 86400]: del _calls[k]
        s["last"] = now
        return s


def _failed_open(s, now):
    """A call where the enrolled voice has never solidly matched, and whole turns keep being rejected: a new mic, a cold, a bad line."""
    return not s["sure"] and s["rejects"] >= OPEN_REJECTS and now - s["start"] >= OPEN_AFTER


def voice_gain(a, channel, info, now=None, call=None, clean=None):
    """The mute mask for a final turn (see speaker.py), or None to keep all of it. Any error or no enrolment keeps the audio. So does a
    call where the voice doesn't fit: OPEN_REJECTS whole turns rejected, OPEN_AFTER seconds in, and no solid match in the whole call.
    Once a call has one solid match the enrolled voice works on this mic, so rejected turns are someone else however long they go on
    (the person may listen for minutes with a room talking); hanging up and calling back starts fresh if a mic dies mid-call.
    A turn sent with a tap (info has tap) is judged but says nothing about the call: it can be a room with nobody of ours in it."""
    now = time.time() if now is None else now
    try:
        import speaker
        ref = speaker.refs().get(channel)
        if ref is None: return None
        s = _check(call or channel, now, call is not None)
        g, kept, sure = speaker.mask(a, ref, clean)
        if kept is None: return g   # no speech: nobody to match or reject
        info["kept"] = round(kept, 2)
        if sure and "tap" not in info: s["sure"] = True; s["rejects"] = 0
        if kept > 0: return g
        if "tap" not in info: s["rejects"] += 1
        if not _failed_open(s, now): info["not_person"] = True
        return None
    except Exception as e:
        print(f"phone: speaker check failed, keeping the audio: {e}", flush=True); return None


def own_span(a, channel, call, seen):
    """Where in a the enrolled voice is, (from, to) in s; () when it is nowhere in it; None when that can't be told (no enrolment, a call
    where the voice doesn't fit, an error)."""
    try:
        import speaker
        ref = speaker.refs().get(channel); now = time.time()
        if ref is None or _failed_open(_check(call or channel, now, call is not None), now): return None
        own = speaker.span(a, ref, seen)
        return (round(own[0], 2), round(min(own[1], len(a) / 16000), 2)) if own else ()
    except Exception as e:
        print(f"phone: could not place the voice in the turn: {e}", flush=True); return None


def voice_at(pcm16k, call, seen):
    """Where the person's voice is in a turn still going on, without its words: a fraction of a second when a look takes several (a busy
    machine). None also when it is nowhere in it: only a whole look can tell others' talk from a short or faint word of theirs."""
    import numpy as np
    return own_span(np.frombuffer(pcm16k, dtype="<i2").astype("float32") / 32768, "browser", call, seen) or None


_yielded = 0.0
def _yield_gpu(secs=120):
    """Ask the kb reranker (if running) to leave the GPU before we use it. Every error ignored; at most one ask per 10 s.
    No ask from a process that can't see the card: a test run that hides it this way (os.environ, after the start) looks to the reranker like one that can."""
    global _yielded
    if os.environ.get("CUDA_VISIBLE_DEVICES", "0").strip() in ("", "-1"): return
    try:
        if time.time() - _yielded < 10: return
        import socket, json
        p = os.path.expanduser("~/.cache/kb-rerank/sock")
        if not os.path.exists(p): return
        _yielded = time.time()
        s = socket.socket(socket.AF_UNIX); s.settimeout(0.2)
        s.connect(p); s.sendall((json.dumps({"yield": secs}) + "\n").encode()); s.recv(100); s.close()
    except Exception: pass


def wav_seconds(b64):
    """How long a base64 wav plays, 0 if it can't be read."""
    if not b64: return 0.0
    try:
        with wave.open(io.BytesIO(base64.b64decode(b64))) as w: return w.getnframes() / w.getframerate()
    except (wave.Error, EOFError, ValueError): return 0.0


ECHO_SOUND = 0.64   # echo_score at or over this: a cut-in turn was the tutor's own line coming back (projects/study-call/tools/echo_audio_test.py)


def _echo_db(a):
    """float32 16 kHz -> (dB spectrogram, 80 Hz-4 kHz in 15.6 Hz bins, 64 ms frames every 10 ms; dB level of each frame)."""
    import numpy as np
    n, hop = 1024, 160
    if len(a) < n: return np.zeros((0, 1)), np.zeros(0)
    idx = np.arange(0, len(a) - n + 1, hop)[:, None] + np.arange(n)[None]
    p = np.abs(np.fft.rfft(a[idx] * np.hanning(n).astype("float32"), axis=1)) ** 2
    f = np.fft.rfftfreq(n, 1 / 16000); p = p[:, (f >= 80) & (f <= 4000)]
    return 10 * np.log10(p + 1e-12), 10 * np.log10(p.sum(1) + 1e-12)


def echo_score(turn, line):
    """How much a turn (float32 16 kHz) sounds like the tutor's own line (the same, as played) coming back through a speaker and a
    room: the best correlation of the turn's voiced stretch with any stretch of the line, on fine spectra (pitch harmonics show, so
    another voice saying the same words scores low). Both are cut to the range the turn has above its own noise, so a quiet echo
    isn't swamped by hiss. 0..1; an echo scores about 0.6-0.8, a person about 0.15-0.5 even with the echo under them."""
    import numpy as np
    T, lt = _echo_db(np.asarray(turn, "float32")); L, _ = _echo_db(np.asarray(line, "float32"))
    if len(lt) < 8 or len(L) < 8: return 0.0
    noise = np.percentile(T, 10, axis=0)                      # each bin's floor, from the turn's quietest frames
    voiced = np.nonzero(lt > np.percentile(lt, 10) + 10)[0]   # frames 10 dB over the quiet ones
    if len(voiced) < 8: return 0.0
    span = T.max() - (noise.mean() + 15)
    T = np.maximum(T[voiced[0]: voiced[-1] + 1], noise + 15); m = len(T)
    if len(L) < m: return 0.0
    L = np.maximum(L, L.max() - span)
    T = T - T.mean(0); T /= np.linalg.norm(T) + 1e-9
    W = np.lib.stride_tricks.sliding_window_view(L, (m, L.shape[1]))[:, 0]
    W = W - W.mean(1, keepdims=True)
    c = (W * T).sum((1, 2)) / (np.linalg.norm(W.reshape(len(W), -1), axis=1) + 1e-9)
    return float(max(0.0, c.max()))


def to16k(wav_b64):
    """base64 wav (tts_wav's) -> float32 16 kHz, None if it can't be read."""
    import numpy as np
    try:
        with wave.open(io.BytesIO(base64.b64decode(wav_b64))) as w: sr = w.getframerate(); a = np.frombuffer(w.readframes(w.getnframes()), "<i2")
    except (wave.Error, EOFError, ValueError, TypeError): return None
    a = a.astype("float32") / 32768
    return a if sr == 16000 else np.interp(np.arange(int(len(a) * 16000 / sr)) * sr / 16000, np.arange(len(a)), a).astype("float32")


LOOK_KEEP = 30   # s a look's sound is kept
DROP_HEAR = 10   # s: a turn without the person's voice is written down for the log only up to this long, and in one try. Whisper goes over a room of
                 # talk up to six times: 64 s of it kept the next question waiting 36 to 44 s (2026-12-28, study-call/slowtap-1228)
_forget = None   # the timer that throws them away; None when no look is kept
_looks = []   # the last two live looks that heard words: (call, its sound, the sound Whisper got laid out on it, what Whisper gave, when), newest last. Two, because the page
              # may look at the next stretch while a final still waits for its turn; a final drops its own call's
def _drop_looks():
    """Throws away each look LOOK_KEEP after it came, whoever is still talking, and comes back for the rest: no sound of theirs is kept after a call."""
    global _looks, _forget
    with _mlock:
        now = time.monotonic(); _looks = [k for k in _looks if now - k[4] < LOOK_KEEP]; _forget = None
        if _looks: _drop_later(LOOK_KEEP - now + _looks[0][4])

def _drop_later(secs):
    global _forget
    _forget = threading.Timer(secs + .01, _drop_looks); _forget.daemon = True; _forget.start()

def _in_look(look, call, pcm16k, full):
    """True when that look had all of this final's speech in it, so Whisper needn't hear it a second time: the same call, the same sound from
    the start, the same parts of it kept, and nobody talking from LOOK_END before the look's end on. On any doubt False: the final is transcribed."""
    import numpy as np
    if not look or look[0] != call or not look[3]: return False
    was, n = look[2], len(look[2])
    if n > len(full) or n < 8000 or not pcm16k.startswith(look[1][:-64]): return False   # the page's last sample or two can differ
    now = full[:n]; e = float(now @ now)
    if not e or float(was @ was) == 0: return False
    k = float(now @ was) / float(was @ was); off = now - k * was
    if float(off @ off) > LOOK_OFF * e: return False   # another stretch muted, or cleaned another way
    m = n % 800; W, N = ((x[m:].reshape(-1, 800) ** 2).mean(1) for x in (k * was, now)); low = np.percentile(N, 95) * 10 ** -5   # 50 dB down: Whisper wrote out a second talker at -40
    if (((W > low) & (N < W / 10)) | ((N > low) & (W < N / 10))).any(): return False   # a twentieth of a second that only one of them has: someone else's words, or theirs lost
    from faster_whisper.vad import VadOptions, get_speech_timestamps
    m = max(0, n - 32000)
    return all(t["end"] + m <= n - LOOK_END * 16000 for t in get_speech_timestamps(full[m:], VadOptions(threshold=0.35, min_silence_duration_ms=150, speech_pad_ms=30)))


# Whisper's own rule: a segment is silence only when it is both likely no-speech and decoded with low confidence.
# Stricter than that on the usual hallucination signs: a segment decoded with very low confidence, one that is repetitive
# (compression ratio), or one the model half-thinks is silence and is not confident about.
def _ok(s):
    if s.no_speech_prob > 0.6 and s.avg_logprob < -1.0: return False
    if s.avg_logprob < -1.4 or getattr(s, "compression_ratio", 0) > 2.4: return False
    if s.no_speech_prob > 0.4 and s.avg_logprob < -0.8: return False
    return True

def _words(segs, n):
    """The words in what Whisper gave for n samples, without what's most likely noise. None: it was a loop, or one of its usual noise words."""
    text = " ".join(s.text.strip() for s in segs if _ok(s)).strip()
    loop = re.compile(r"(?i)\b(\w+(?:\W+\w+){0,3}?)(?:\W+\1\b){3,}")   # the same few words over and over: a loop, not speech
    if loop.search(text):
        rest = loop.sub(r"\1", text)   # a long memo keeps its real words: drop only the loop (a whole-text reject lost a 5-min memo, 2026-11-28)
        if len(rest.split()) < 30 or len(rest) < len(text) / 2: return None
        text = rest
    if re.fullmatch(r"(?i)\W*(thank you|thanks for watching|thanks for listening|please subscribe|subtitles by.*|you|bye|bye-bye|okay|ok|yeah|oh|uh|um|hmm|mm|\.+)\W*", text) and n < 16000 * 1.5: return None  # whisper's usual noise words
    return text

TURN_LOCK, TURN_WAIT_S = threading.Lock(), 5
def late_by(ask):
    """seconds between the end of a turn's sound and its arrival, when the page had to send it again (late=): 0 to 120"""
    try: return min(120.0, max(0.0, float(ask["late"][0])))   # nan: max() gives 0.0
    except (KeyError, ValueError): return 0.0
def kept_part(ask, n):
    """A tapped turn of n s can start with sound the page had kept from an earlier turn, and that can be older than what follows it
    (`kept=12.5:4.0`: it began 12.5 s ago and is 4 s long) -> (12.5, 4.0), or (0.0, 0.0) without one."""
    try: ago, long = (float(x) for x in ask["kept"][0].split(":"))
    except (KeyError, ValueError): return 0.0, 0.0
    return (min(120.0, ago), min(n, long)) if 0 < long <= ago and long < 60 else (0.0, 0.0)

def tapped(a, channel, seen, last=False):
    """Where in a the question is that somebody sent with a tap, (from, to) in s, or None (see speaker.near). last: the last place speaker.span finds them."""
    try:
        import speaker
        ref = speaker.refs().get(channel); return speaker.span(a, ref, seen, last=True) if last else speaker.near(a, ref, seen)
    except Exception as e:
        print(f"phone: could not look for the tapped question: {e}", flush=True); return None


def stt(pcm16k, partial=False, channel="browser", info=None, call=None, seen=None, cut=False, tap=False):
    """16 kHz mono int16 little-endian bytes to text. Drops what's most likely noise, not speech.
    partial: a look at speech still going on, for showing it live; gives None rather than wait behind another transcription.
    channel: browser or line, which enrolled voice to compare a final with. info, a dict, gets kept (fraction of the turn that
    was the enrolled voice) and not_person (none of it was: the text is "" and what was heard goes to the log). call: the call's id.
    tap: the person sent this one with a tap. When the voice check finds nobody, a looser one looks for a short question near the end;
    when that finds nobody either, nothing is transcribed, so the answer is quick. info gets tap then: whether the looser check found it."""
    import numpy as np
    global _looks, _forget
    info = {} if info is None else info; i = 0
    a = np.frombuffer(pcm16k, dtype="<i2").astype("float32") / 32768
    if len(a) < 16000 * 0.25: return ""
    _yield_gpu()
    st, _ = models()
    if partial and _mlock.locked(): return None   # before the work below, not after it
    clean = isolate(a, PRE) if PRE != "base" else a   # before the mask: isolate learns the room from the quietest frames, and muted ones would fool it
    whole = a, clean
    if seen is not None:
        own = own_span(a, channel, call, seen); info["own"] = own
        # people talking: the page ended the turn on the asker's voice, or it is still open a second after they were done. Keep only their
        # stretch, or the mask below meets pieces that are half them and half the room, and mutes the question with the room
        if cut and own and (not partial or len(a) / 16000 - own[1] >= 1.0): i, j = int(own[0] * 16000), int(own[1] * 16000); a, clean = a[i:j], clean[i:j]
    if partial:   # the live look is masked too, so a nearby talker doesn't flash up as the person's words
        try:
            import speaker
            ref = speaker.refs().get(channel); now = time.time()
            g, kept = speaker.mask(a, ref, clean)[:2] if ref is not None and not _failed_open(_check(call or channel, now, call is not None), now) else (None, 0)
        except Exception: g = kept = None
        if info.get("own") == () and kept != 0: info["own"] = None   # no speech in it, or a short or faint word that passes here below the bar of span()
    else:
        g = None
        if tap: info["tap"] = False
        hit = tapped(a, channel, seen) if tap and info.get("own") == () else None
        if not hit:
            g = voice_gain(a, channel, info, call=call, clean=clean)
            # After a tap the search above has the last word: it found them in a second of sound. The mask takes the mean over pieces of up to 3 s, where a short
            # question is mostly the room, and lost 4 of 40. Only the last place they were found: from the first to the last can be half a minute of
            # other people (projects/study-call/tapdrop-1229, tapdrop-review-1229)
            if tap and info.get("own") and info.get("not_person") and (hit := tapped(whole[0], channel, seen, last=True)): a, clean = whole; del info["not_person"]; info.pop("kept", None)
        if hit: i = int(hit[0] * 16000); a = a[i:int(hit[1] * 16000)]; clean = clean[i:i + len(a)]; info["tap"] = True; info["at"] = hit
        if tap and info.get("not_person"): print(f"phone: {channel} tap, {len(a) / 16000:.1f}s with nobody we know in it", flush=True); return ""
    if info.get("not_person") and len(a) > 16000 * DROP_HEAR:   # its words go nowhere but the log, and the next question would wait for them
        print(f"phone: {channel} turn {len(a) / 16000:.1f}s is not the enrolled voice, dropped unheard", flush=True); return ""
    a = clean if g is None else clean * g
    full = np.zeros(len(pcm16k) // 2, dtype="float32"); full[i:i + len(a)] = a   # what Whisper gets, laid out on the whole sound
    if not _mlock.acquire(blocking=not partial): return None
    try:
        # _hint is None on distil-whisper: with a prompt it gave no segments at all for 22 of 51 chunks of real speech
        # (the "long turns come back empty" bug); without it, 0 of 136, clean or choppy. Finals get beam search.
        had = None if partial or _beam != 1 or call is None or info.get("tap") else next((k for k in reversed(_looks) if all(map(_ok, k[3])) and _words(k[3], len(a)) and _in_look(k, call, pcm16k, full)), None)
        if had: segs = had[3]; info["look"] = True
        else: segs = list(st.transcribe(a, language="en", beam_size=1 if partial else _beam, vad_filter=True, condition_on_previous_text=False, hotwords=_hint, **({"temperature": 0.0} if info.get("not_person") else {}))[0])
        if call is not None and _beam == 1:
            if not partial: _looks = [k for k in _looks if k[0] != call or not pcm16k.startswith(k[1][:-64])]   # said and done; a look at the next stretch stays
            elif segs:
                _looks = [*_looks[-1:], (call, bytes(pcm16k), full, segs, time.monotonic())]
                if not _forget: _drop_later(LOOK_KEEP)
    finally: _mlock.release()
    text = _words(segs, len(a))
    if text is None: return ""
    if info.get("not_person"):
        print(f"phone: {channel} turn {len(a) / 16000:.1f}s is not the enrolled voice, dropped {text!r}", flush=True); return ""
    if info.get("kept", 1) < 1: print(f"phone: {channel} turn {len(a) / 16000:.1f}s kept {info['kept']:.0%} as the enrolled voice", flush=True)
    return text

# --------------------------------------------------------------------------------------------------- agents


def last_start(name):
    """The newest start of agent NAME in log.jsonl: {session, login, thread...}, or None."""
    found = None
    try:
        with open(LOG, "rb") as f:
            for line in f:
                if name.encode() not in line: continue
                try: e = json.loads(line)
                except ValueError: continue
                if e.get("name") == name and e.get("session") and e.get("event") == "start":
                    found = e
    except OSError: pass
    return found


def log_event(**e):
    """One line in ~/log.jsonl, in the starter's shape."""
    import datetime as dt
    try:
        with open(LOG, "a") as f: f.write(json.dumps({"at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), **e}) + "\n")
    except OSError: pass


def fresh_name():
    """An agent code nobody has used (a used one would resume that agent's session when next named)."""
    try: seen = LOG.read_bytes()
    except OSError: seen = b""
    while True:
        n = "a" + secrets.token_hex(2)
        if f'"name": "{n}"'.encode() not in seen and not (RUN / f"{n}.json").exists(): return n


def best_login():
    """The login with the most weekly room among those a call can use (study.open_logins). Until 2026-12-30 an ordinary call read the
    weekly number alone, picked a login whose sign-in had ended, and the line dropped after two seconds."""
    try: return study.study_login()
    except study.NoLogin: return os.environ.get("CLAUDE_CONFIG_DIR", str(HOME / ".claude"))


def login_shut(login):
    """A login the starter keeps a number for, and that a call can't use now."""
    return any(str(Path(k).expanduser()) == login for k in study._state("usage.json") if k != "_checked") and login not in study.open_logins()


def copy_session(sid, src, dst):
    for f in Path(src).glob(f"projects/*/{sid}.jsonl"):
        to = Path(dst) / f.relative_to(src); to.parent.mkdir(parents=True, exist_ok=True); shutil.copy2(f, to)
        return True
    return False


def thread_of(name):
    """The thread agent NAME last worked in."""
    st = last_start(name)
    return (st or {}).get("thread")


# --------------------------------------------------------------------------------------------------- calls

CALLS, RINGS = {}, {}
_glock = threading.Lock()
ASIDE = os.environ.get("PHONE_ASIDE", "")   # what steps aside during a call. Only where the phone itself and the caller's browser run outside it; a drop-in for hive-phone.service sets it
_stepped, _stepped_lock = None, threading.Lock()   # None: not known yet, a service that died in a call may have left it aside


def aside():
    """While anybody is on a call, the agents and their jobs (ASIDE) get the processor only when nothing else wants it. This service has ten times
    their weight already, but with a hundred of them waiting for 20 cores each piece of a sentence still queues behind them. Undone when the last
    call ends, and at the start. In a thread of its own: systemd takes a moment, and nobody waits for it."""
    if ASIDE: threading.Thread(target=_aside, daemon=True).start()


def _aside():
    global _stepped
    with _stepped_lock:
        want = any(not c.ended for c in list(CALLS.values()))
        if want == _stepped: return
        ctl = lambda *a: subprocess.run(["systemctl", "--user", *a], check=True, capture_output=True, timeout=30)
        try:
            if want: ctl("set-property", "--runtime", ASIDE, "CPUWeight=idle")
            else:   # its own file goes, so whatever weight others set for the slice holds again ("CPUWeight=" would pin it at the usual one)
                f = Path(os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}") / f"systemd/user.control/{ASIDE}.d/50-CPUWeight.conf"
                if f.exists(): f.unlink(); ctl("daemon-reload")
            _stepped = want
        except (OSError, subprocess.SubprocessError) as e: print(f"phone: {ASIDE} {'does not step aside' if want else 'is still aside'}: {type(e).__name__}: {e}", flush=True)
FIRST_BIT = re.compile(r"(\S.{23,}?(?:[,;:\u2013\u2014]| -))\s+(?=\S)", re.S)   # a turn's first piece may end at a comma: the voice starts that much sooner
SENT_END = re.compile(r"(?<=[.!?])[\"')\]]?\s+|\n+")

JOIN = "and|but|or|so|because|which|that|who|when|where|while|if|unless|until|although|though"   # a new part of the sentence starts here
JOIN2 = "with|without|from|for|to|into|onto|by|at|on|in|about|after|before|through|between|under|over|across|around|during|against|than"   # or, second best, here
LOOSE = re.compile(rf"(?:{JOIN}|{JOIN2}|of|as|the|an?|is|are|was|were|be|been|am|it'?s|i|you|we|they|he|she|it|not|no|very|more|most|less|just|only|my|your|our|their|his|her|its|this|these|those|will|would|can|could|should|may|might|must|do|does|did|have|has|had|need|needs|want|wants|going|able|used|out|up|down|back|such|even|both|either|how|what|why)", re.I)   # a voice never stops after one of these
LONG, PART = 9, (5, 8)   # words: a first sentence this long is split, after so many of them

def phrase(buf):
    """Where the first piece of a long sentence without a comma may end, so the voice starts before the sentence is written and made: in front of a
    word that starts a new part of it. (the piece, the rest) or None. Five words last about as long as the next piece takes to make."""
    w = list(re.finditer(r"\S+", buf))
    if len(w) < LONG or "`" in buf or "[" in buf: return None
    for joins in (JOIN, JOIN2):
        for k in range(PART[0], min(PART[1], len(w) - 3) + 1):   # the last word may still be growing, and a word or two alone make no piece
            if re.fullmatch(joins, w[k][0], re.I) and w[k - 1][0].isalpha() and not LOOSE.fullmatch(w[k - 1][0]): return buf[:w[k - 1].end()], buf[w[k].start():]
    return None

def first_part(text):
    """[its first sentence (or, when it's one sentence, its first part up to a comma), the rest], or [text] when it can't be split."""
    m = SENT_END.search(text)
    if m and m.end() < len(text) and m.start() > 0: return [text[:m.end()].strip(), text[m.end():].strip()]
    m = FIRST_BIT.match(text)
    return [m[1].strip(), text[m.end():].strip()] if m and m.end() < len(text) else [text]


def speakable(t):
    t = re.sub(r"[\ud800-\udfff]", "", t)   # half a character: the transcript couldn't be written with one in it
    t = re.sub(r"```.*?```", " ", t, flags=re.S)
    t = re.sub(r"`([^`]*)`", r"\1", t)
    t = re.sub(r"https?://\S+", "a link", t)
    t = re.sub(r"[*_#>|~]+", "", t)
    t = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", t)
    return re.sub(r"\s+", " ", t).strip()


class NoBox(RuntimeError):
    """This Hive's agents run in a sandbox, and it doesn't work here now: nothing is started without it."""


BOXED_CALL = """- `phone transfer` works from in here, for the call you are on. `phone ring`, `phone sms` and the other `phone` commands don't."""
_box_works = []


def in_box(name):
    """core/sandbox.py with NAME's box ready to start, or None where agents run without the sandbox. A brain has an agent's tools, so it runs where
    agents run. The check takes a second or two and is made once: a sandbox that works goes on working while this service runs."""
    sb = study.core_sandbox()
    if not sb.on(): return None
    if not _box_works:
        r = sb.check()
        if r.get("slow"): r = sb.check()   # it only ran out of time, on a busy machine: once more
        if not r["works"]: raise NoBox(r["why"], bool(r.get("slow")))
        _box_works.append(True)
    sb.prepare(name); sb.ensure_broker(); open_door(name)
    if not sb.ready(name): print(f"phone: the broker wasn't ready for {name}: its posts may fail", flush=True)
    return sb


DOORS, _dlock = {}, threading.Lock()   # agent name -> its Door


def open_door(name):
    """With the sandbox on, listen on a socket of NAME's own, in the folder only its box sees (core/sandbox.py prepare). Who is asking is the
    socket it came by, never what the request says. Opened when a call comes to need it, and kept while this service runs. Without one the call
    goes on: the agent can't pick up, and the person hears so."""
    try:
        sb = study.core_sandbox()
        if not sb.on() or sb.JUDGE.fullmatch(name): return False   # who judges a step takes no calls
        fd = os.open(sb.prepare(name), os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            at = f"/proc/self/fd/{fd}/phone.sock"   # by its folder's number: a Unix socket's path may be 107 bytes at most
            with _dlock:
                old = DOORS.get(name)
                try: st = os.lstat(at); there = (st.st_dev, st.st_ino)
                except FileNotFoundError: there = None
                if old and there == old.ino: return True
                if there: os.unlink(at)
                d = Door(at, DoorH); st = os.lstat(at); d.agent, d.ino = name, (st.st_dev, st.st_ino)
                DOORS[name] = d; threading.Thread(target=d.serve_forever, daemon=True).start()
            if old: old.shutdown(); old.server_close()
            return True
        finally: os.close(fd)
    except Exception as e: print(f"phone: no way in for {name} from its sandbox: {type(e).__name__}: {e}", flush=True); return False


def _born(pid):
    try: return Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[19]
    except (OSError, IndexError): return None


def end_boxed(p):
    """End a run in the sandbox with all it started. Ending the program we started leaves them running: the box is made to outlive a restart of the starter."""
    kids = {}
    for d in Path("/proc").iterdir():
        try: kids.setdefault(int((d / "stat").read_text().rsplit(")", 1)[1].split()[1]), []).append(int(d.name))
        except (ValueError, OSError, IndexError): pass
    tree, todo = {}, [p.pid]
    while todo: q = todo.pop(); tree[q] = _born(q); todo += kids.get(q, [])
    for sig, wait in ((signal.SIGTERM, 2), (signal.SIGKILL, 5)):
        for q, born in reversed(tree.items()):
            if born and _born(q) == born and (q != p.pid or p.poll() is None):
                try: os.kill(q, sig)
                except OSError: pass
        end = time.time() + wait
        while time.time() < end:
            p.poll()   # ours is reaped here
            if not any(born and _born(q) == born for q, born in tree.items()): return
            time.sleep(0.05)


def start_claude(name, prompt, login, call_id, limited=False, resume=None, sb=None):
    """The process of an agent that takes a call. It reads its first message from stdin and says nothing before that.
    Without the look at git (the state of the home folder's repo, put in its first message): on 2026-12-30 it sat 11 s waiting for the disk there."""
    argv = ["claude", "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
            "--include-partial-messages", "--model", BRAIN_MODEL, "--dangerously-skip-permissions", "--append-system-prompt", prompt]
    if BRAIN_EFFORT: argv += ["--effort", BRAIN_EFFORT]
    if resume: argv += ["--resume", resume, "--fork-session"]
    env = {**os.environ, "CLAUDE_CONFIG_DIR": login, "PHONE_CALL": call_id, "HIVE_NAME": name, "CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS": "1",
           "CLAUDE_CODE_DISABLE_FILE_MENTIONS": "1",   # what a caller says, or a post read to them, attaches no file
           "TMPDIR": os.environ.get("TMPDIR", str(HOME / ".cache/hive-tmp")),
           **({"HIVE_POST_VIA": "limited"} if limited else {})}   # G1d: a limited sign-in's call; kb then leaves the facts out too
    if sb: argv, env = sb.wrap(argv, {**env, "ENABLE_CLAUDEAI_MCP_SERVERS": "false", "_BOX_KEEP": "PHONE_CALL HIVE_POST_VIA"}, name)
    return subprocess.Popen(argv, cwd=str(HOME), env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, text=True, bufsize=1)


class Spare:
    """An agent started before anybody calls. The next ordinary call takes it (take_spare), with its name, its login and its id: the id is in its env as PHONE_CALL.
    It has been told nothing about the call: pick_up puts that at the start of its first message."""

    def __init__(self):
        self.id, self.name, self.login, self.born = uuid.uuid4().hex[:10], fresh_name(), best_login(), time.time()
        try: self.seen = LOG.stat().st_size
        except OSError: self.seen = 0
        self.p = start_claude(self.name, SPEAK_RULES + NEW_AGENT.format(name=self.name, about="Your first message says what is known about the call."), self.login, self.id)

    def good(self):
        """It can still take a call: it runs, isn't old (it read the person's rules and the date when it started), its login is open, and nobody else got its name."""
        if self.p.poll() is not None or time.time() - self.born > SPARE_S or time.strftime("%F") != time.strftime("%F", time.localtime(self.born)): return False
        if study.core_sandbox().on() or login_shut(self.login) or (RUN / f"{self.name}.json").exists(): return False
        try:
            with open(LOG, "rb") as f: f.seek(self.seen); return f'"name": "{self.name}"'.encode() not in f.read()   # the log since it started
        except OSError: return True

    def stop(self):
        for do in (self.p.stdin.close, self.p.terminate):
            try: do()
            except OSError: pass
        try: self.p.wait(5)
        except subprocess.TimeoutExpired: self.p.kill(); self.p.wait(5)
        for f in (self.p.stdout, self.p.stderr): f.close()


class Brain:
    """One claude -p process in stream-json mode. Speaks via call.say(); calls call.turn_done() at each result."""

    LATE = 4   # s an open turn gets to stop before new words go in behind it

    def __init__(self, call, name, prompt, resume=None, login=None, first=None, register=None, unheard=False, spare=None):
        """register: {thread, post} makes this brain an agent of its own (IM-2): a start record in log.jsonl and ~/run/NAME.json once
        claude says its session, an end record when it stops, so `hive who`, the Agents page and a later post to NAME (which resumes
        this session) all see it. Only for a brain under a fresh name: a copy of an existing agent must not touch that agent's records.
        unheard: nothing of its answer to FIRST is spoken (GREETED), and what the person says meanwhile waits for that answer to end.
        spare: the agent that was waiting (Spare) takes the call. It has its prompt and its login already."""
        self.call, self.name, self.dead = call, name, False
        self.register, self.reg, self._rlock, self._elock = register, None, threading.Lock(), threading.Lock()
        self.unheard, self.born = unheard, time.time()
        self.open, self.drop, self.next, self._slock = 0, False, [], threading.Lock()   # turns it hasn't finished; the open one was cut off; what to send once it has stopped: [words, they had finished]
        self.spare, self.login = spare, spare.login if spare else login or best_login()
        limited = bool(getattr(call, "limited", False))
        if limited: prompt += "\n" + LIMITED_CALL
        self.box = sb = None if spare else in_box(name); self.boxed = bool(sb)
        if sb: prompt += sb.NOTE + BOXED_CALL
        self.p = spare.p if spare else start_claude(name, prompt, self.login, call.id, limited, resume, sb)
        self.out = None
        if register:
            SESSIONS.mkdir(exist_ok=True); self.out = SESSIONS / f"{name}-{time.strftime('%m%d-%H%M%S')}.jsonl"
        threading.Thread(target=self._read, daemon=True).start()
        threading.Thread(target=self._err, daemon=True).start()
        if first: self.send(first)

    def _write(self, m):
        try: self.p.stdin.write(json.dumps(m) + "\n"); self.p.stdin.flush()
        except (OSError, ValueError): self.dead = True

    def send(self, text):
        if self.dead: return
        self.open += 1
        self._write({"type": "user", "message": {"role": "user", "content": text}})

    def instead(self, text, sure=True):
        """Stop the turn it is on, if any, and take TEXT. It is still the same session: it knows what it had said and was doing.
        sure: they had finished, so hush() doesn't take these words back."""
        with self._slock:
            if self.dead or not self.open: return self.send(text)
            self.next.append([text, sure])
            if not self.unheard: self._cut_turn()   # the unheard turn is over in a moment, and a claude still starting takes no interrupt
        def late(want=self.open):   # it answers in well under a second; if it doesn't, the words go in behind the old turn
            with self._slock:
                if not self.next or self.open != want or self.dead: return
                if self.unheard: return self._cut_turn()   # two messages in at once can become one turn, and this one isn't spoken
                self.send(self._waiting())
        threading.Timer(self.LATE, late).start()

    def _waiting(self):
        t, self.next = "\n".join(t for t, _ in self.next), []; return t

    def sure(self):
        """They had finished after all."""
        with self._slock: self.next = [[t, True] for t, _ in self.next]

    def hush(self):
        """Stop the turn it is on: the person hadn't finished. The rest of their words follow (instead)."""
        with self._slock:
            if self.open and not self.dead:
                self.next = [x for x in self.next if x[1]]
                if not self.unheard: self._cut_turn()

    def _cut_turn(self):
        if self.drop: return   # already stopping
        self.drop = True; self._write({"type": "control_request", "request_id": secrets.token_hex(4), "request": {"subtype": "interrupt"}})

    def speak(self, s):
        s = speakable(s)
        if not s or self.drop or self.unheard: return False
        self.call.at("first words")
        if self.call.mouth: self.call.mouth.put(s, self)   # ordinary calls: made into sound beside this thread, so the next words keep coming
        else: self.call.say(s, self)
        return True

    def _err(self):
        for line in self.p.stderr: self.call.note(f"brain stderr: {line.strip()[:300]}")

    def _read(self):
        buf, spoke = "", False
        for line in self.p.stdout:
            if self.out:
                try:
                    with open(self.out, "a") as f: f.write(line)
                except OSError: pass
            try: m = json.loads(line)
            except ValueError: continue
            t = m.get("type")
            if t == "system" and m.get("session_id") and self.register and not self.reg:
                if "thread_soon" in self.register: threading.Thread(target=self._registered, args=(m["session_id"],), daemon=True).start()   # its thread is still being opened: the hello doesn't wait for that
                else: self._registered(m["session_id"])
            if t == "stream_event":
                ev = m.get("event") or {}
                if ev.get("type") == "content_block_delta" and (ev.get("delta") or {}).get("type") == "text_delta":
                    buf += ev["delta"].get("text", "")
                    if not self.drop: self.call.at("agent began")
                    parts = SENT_END.split(buf)
                    if len(parts) == 1 and not spoke and self.call.mouth:
                        if c := FIRST_BIT.match(buf): parts = [c[1], buf[c.end():]]
                        elif c := phrase(buf): parts = list(c)
                    for s in parts[:-1]: spoke = self.speak(s) or spoke
                    buf = parts[-1]
                elif ev.get("type") == "content_block_start" and (ev.get("content_block") or {}).get("type") == "tool_use":
                    spoke = self.speak(buf) or spoke
                    buf = ""
                    if not spoke: self.call.filler(self)
                    if not self.unheard: self.call.thinking(True)
                elif ev.get("type") == "content_block_stop" and buf and self.call.mouth:   # this text is complete: a short answer doesn't wait for the turn to close
                    spoke = self.speak(buf) or spoke
                    buf = ""
                elif ev.get("type") == "message_start":
                    if not self.drop: self.call.at("agent took it")
                    self.call.thinking(False)
                elif ev.get("type") == "content_block_start" and (ev.get("content_block") or {}).get("type") == "thinking" and not self.drop: self.call.at("thought")
            elif t == "result":
                spoke = self.speak(buf) or spoke
                failed = m.get("is_error") and not self.drop and not spoke
                if self.unheard and not failed:
                    print(f"phone: call {self.call.id}: the agent was ready {time.time() - self.born:.2f}s after {f'the call came, started {self.born - self.spare.born:.0f}s before it' if self.spare else 'it was started'}", flush=True)
                    threading.Thread(target=self.hold, daemon=True).start()
                with self._slock:
                    self.open = max(0, self.open - 1); self.drop = self.unheard = False
                    if t := self._waiting(): self.send(t)
                buf, spoke = "", False
                if failed and self.call.mouth:   # a login out of room or signed out, say: another agent takes the call over, on another login
                    why = str(m.get("result") or m.get("subtype"))[:200]
                    if study._REFUSED.search(why): study.REFUSED[self.login] = time.time() + study.REFUSED_S
                    self.call.note(f"brain error: {why}")
                    print(f"phone: call {self.call.id}: the agent on {Path(self.login).name} failed: {why}", flush=True); break
                if self.call.mouth and not t: self.call.mouth.mark(lambda: self.call.turn_done(self))   # a transfer waits for the last line
                elif not t: self.call.turn_done(self)
        self.dead = True
        self._end_box()   # the run record goes last: core/broker.py reads there that a limited sign-in's call made this agent
        self._ended()
        self.call.brain_exit(self)

    def hold(self):
        """Its program code stays in memory for the rest of the call (warm.py). Not in the sandbox: the process we started isn't claude itself there."""
        if not self.dead and not self.boxed: warm.hold_other(self.p.pid)

    def _registered(self, session):
        if self.register.get("thread_soon"): self.register["thread_soon"].wait(30)
        with self._rlock:
            if self.reg or self.dead: return
            def proc():
                try: return Path(f"/proc/{self.p.pid}/stat").read_text().rsplit(")", 1)[1].split()[19]
                except (OSError, IndexError): return None
            try: boot = Path("/proc/sys/kernel/random/boot_id").read_text().strip()
            except OSError: boot = None
            rec = {"name": self.name, "pid": self.p.pid, "session": session, "post": self.register.get("post") or f"phone call {self.call.id}",
                   "login": self.login, "thread": self.register.get("thread"), "from": "phone", "out": str(self.out), "proc": proc(), "boot": boot,
                   "model": BRAIN_MODEL, "by": "phone"}
            if getattr(self.call, "limited", False): rec["outside"] = True   # G1d: core/memory.py _Runs.add walls this agent from then on
            import datetime as dt
            rec["at"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
            try:
                RUN.mkdir(exist_ok=True); (RUN / f"{self.name}.json").write_text(json.dumps(rec))
            except OSError as e: self.call.note(f"run record: {e}")
            log_event(event="start", **{k: v for k, v in rec.items() if k not in ("at", "by")}, phone=self.call.id)
            self.reg = rec

    def _ended(self):
        with self._rlock:
            r, self.reg = self.reg, None
            if not r: return
            try: (RUN / f"{self.name}.json").unlink()
            except OSError: pass
            log_event(event="end", name=self.name, session=r["session"], pid=r["pid"], exit=self.p.poll())

    def _end_box(self):
        with self._elock:   # the reader waits here for a hang-up's stop() to have ended everything
            box, self.box = self.box, None   # once: after that the pid may be another program's
            if box: end_boxed(self.p)

    def stop(self):
        self.dead = True
        try: self.p.stdin.close()
        except OSError: pass
        try:
            if self.boxed: self._end_box()
            else: self.p.terminate()
            self.p.wait(5)
        except Exception:
            try: self.p.kill()
            except Exception: pass
        self._ended()


# Printed once by `phone answer`, so only the agent that picks up reads it.
ON_THE_LINE = """`phone talk {id} "what you say"` speaks your words, waits and prints what the person says back. Keep running it until it says the call ended, then carry on with your work where you left off.
Talk like on a phone: one to three short sentences, no markdown, ids, paths or links. Before a slow tool call, say one short line first.
`phone transfer NAME --call {id}` puts them through to another agent; `phone hangup {id} "bye"` ends the call.
You can work between turns: post in a thread, ask an agent on the board and wait for its answer, run a short script or look-up. Keep each under a minute; for anything bigger, start a new agent on it (hive post --model sonnet with a mention of new, in its own thread) and tell the person.
One voice per call: to bring in other agents, ask them on the board and relay what they say, or transfer the call."""

HANGUP_QUIET_S, HANGUP_GRACE_S, HANGUP_WAIT_S = 2.5, 2.0, 90  # a hang-up waits for this much quiet after their voice, this long after our goodbye ends, and this long at most


class AgentLine:
    """The agent itself on the line, talking through `phone talk` from its own session. Stands where a Brain would:
    what the person says queues here until the agent's next `phone talk` or `phone listen` collects it."""

    def __init__(self, call, name):
        self.call, self.name, self.dead, self.heard, self.spoke = call, name, False, [], time.time()

    def send(self, text):
        with self.call.cv:
            self.heard.append(text); self.call.cv.notify_all()
        t0 = time.time()
        def nudge():  # an agent with a big context can take a while to reply: one filler, so the line isn't dead air
            if not self.dead and self.call.brain is self and self.spoke < t0 and self.heard == []: self.call.filler(self)
        threading.Timer(FILLER_S, nudge).start()

    instead = send   # the agent reads it at its next `phone talk`; what it had still to say was dropped already

    def take(self, timeout):
        """What the person said since the last take: waits up to TIMEOUT for something, the end of the call, or a transfer away."""
        end = time.time() + timeout
        with self.call.cv:
            while not self.heard and not self.dead and not self.call.ended and not self.call.muted and self.call.brain is self and time.time() < end:
                self.call.cv.wait(max(0.1, end - time.time()))
            out, self.heard = self.heard, []
            return out

    def stop(self):
        self.dead = True
        with self.call.cv: self.call.cv.notify_all()


class NotYours(Exception):
    """The agent that asks isn't the one on the line."""


KEEP_AUDIO = 30   # events that still carry their TTS audio; older ones keep only the text (the page has long played them)


class Call:
    mouth = ear = spare = None; limited = False

    def __init__(self, who="person", ring=None, spare=None):
        self.id = spare.id if spare else uuid.uuid4().hex[:10]
        self.spare = spare       # the waiting agent that takes it (pick_up)
        self.events, self.cv = [], threading.Condition()
        self.lines = []          # transcript: (speaker, text)
        self.brain = None
        self.agent = "Hive"        # who is on the line
        self.thread = None       # the thread the call belongs to, for showing it live there
        self.partial = ""        # what the person is saying right now, before their turn ends
        self.windows = {}        # how much each bit of the open turn sounds like the person (speaker.span)
        self.state = "connecting"
        self.muted = False       # the person muted their mic: agents keep working instead of waiting for words
        self.started, self.last = time.time(), time.time()
        self.busy_since = None   # a turn is out to the brain since then
        self.pending = None      # a transfer waiting for the current turn to finish
        self.gate = threading.Lock()    # a line goes out, or the person cuts in: never both at once
        self.asked = threading.Event(); self.asked.set()   # cleared while a summon is being posted
        self.saying = threading.Lock()  # a sentence in TTS goes out before a transfer's hold, so the hold can't cut it off
        self.ring = ring
        self.notes = []
        self.ended = False
        self.quiet = False       # a test call: no transcript on the board
        self.leaving = None      # the brain that ran `phone transfer`: muted from then on
        self.summoned = None     # (name, at): the agent asked to pick up itself
        self.voice_at = 0.0      # the last moment the person's voice came in
        self.stt_busy = 0        # their turns still being transcribed: words on the way
        self.say_until = 0.0     # when what we've sent should have finished playing
        self.spoken = []         # the last few lines spoken aloud (not card-only lines): what an echo through the mic can be
        self.voiced = []         # (text, starts, ends): when each of the last few spoken lines plays, by the server's clock
        self.cut = None          # (at, [lines]): the last cut-in, and the spoken lines it stopped before they ended
        self.open = None         # the start of a line whose first sentence went out and whose rest is still being made (say_rest)
        self.stops = 0           # how often the person has cut the voice off: a line still being made (say) stops there
        self.resaid = []         # lines said again after an echo cut them: once each, so an echo can't loop them
        self.voiced_audio = {}   # starts -> the line's audio (16 kHz), for the voiced lines: what an echo sounds like (study calls, and talk.Ear.check)
        self.parts = False       # the page can play a line's sound in two parts (say); one that hasn't reloaded can't
        self.study = False       # a study call (study.py): the brain watches the board; no summon, transfer or keep_turn
        self.mode = "voice"      # study call: voice / card / quiet (DESIGN 4)
        self.chat = ""           # study call: the chat it was started from as `hive read` prints it now (chat_watch), for the tutor (study.CHAT_NOTE)
        self.key = None          # study call: the per-call key every route of it needs (?k=)
        self.said_at = 0.0       # the last line spoken aloud
        self.polled_at = time.time()   # study call: the page's last events poll; a closed tab stops polling (reaper)
        self.look_at = 0.0       # study call: the last asked look (a Look now tap), for the throttle on POST /frame
        self.turns = {}          # the turns the page numbered: number -> {done, out}; it sends one again when no answer came, and it is heard once
        self.pics = set()        # study call: (picture, why) the tutor has been given; the page sends one again when its answer got lost
        self.mouth = self.ear = None   # ordinary calls (talk.py): the agent's lines go out through Mouth, the person's sound comes in through Ear
        self.hushed = False      # the person cut in: the voice waits until it's clear whether that was a turn
        self.on_hold = []        # what they said with nobody on the line yet: whoever picks up gets it
        self.stopped = None      # when the person stopped talking, in a turn nobody has answered yet (Ear.finish)
        self.step = {}           # that turn's steps, each at the first time it happened (at): the log says where the wait went
        self.waits = []          # s from there until the answer's first sound was on its way, for each turn: the call list keeps them
        self.guessed = None      # (brain, note): it has the words of a turn that isn't over yet (guess)
        self.lost = 0            # agents lost during the call (brain_lost)
        self.known = set()       # the agents this call was ever for: a sandboxed one hears nothing of any other call (DoorH)
        self.limited = False     # a limited sign-in's call (the dash's X-Hive-Via header): its posts go out via limited and its brains go without the person's facts (G1d)

    # events --------------------------------------------------------------
    def emit(self, kind, **kw):
        with self.cv:
            self.events.append({"kind": kind, **kw, "n": len(self.events), "at": time.time()})   # n is the page's place in the stream: no field of kw may replace it
            if len(self.events) > KEEP_AUDIO: self.events[-KEEP_AUDIO - 1].pop("audio", None)   # an hour-long call's old TTS would pile up in memory
            self.cv.notify_all()

    def note(self, s):
        self.notes.append(s); self.notes[:] = self.notes[-50:]

    def wait(self, after, timeout=25):
        end = time.time() + timeout
        with self.cv:
            while len(self.events) <= after and not self.ended and time.time() < end:
                self.cv.wait(max(0.1, end - time.time()))
            return [dict(e) for e in self.events[after:]]   # copies: emit() strips old audio while a reply may be encoding

    # speech --------------------------------------------------------------
    def at(self, step):
        self.step.setdefault(step, time.time())

    def study_line(self, text, brain, spoken):
        """A study tutor's line: spoken (TTS, as say) or for the card only."""
        if brain is not self.brain or self.ended: return
        if spoken: return self.say(text, brain)
        self.lines.append((self.agent, text))
        self.emit("card", text=text, agent=self.agent)

    def sound(self, text):
        """(the line as base64 wav, its speed)"""
        if text == HELLO: return fixed_sound(text)
        spd = get_speed(); return base64.b64encode(tts_wav(text, speed=spd)).decode(), spd

    def say(self, text, brain, again=False, live=None, made=None):
        """again: a line an echo cut off, said once more (resume_cut): not a new line in the transcript.
        live: asked once more when the sound is there: False (the person spoke meanwhile) and the line isn't said, and this returns False.
        made: its sound(), when it's there already."""
        with self.saying:
            if brain is not self.brain or brain is self.leaving or self.ended: return
            if not again and not live: self.lines.append((self.agent, text)); self.spoken = (self.spoken + [text])[-4:]
            self.said_at = time.time()
            t0 = time.time()
            bits = first_part(text) if self.study and self.parts and not made and not live else [text]
            try: audio, spd = made or self.sound(bits[0])
            except Exception as e: self.note(f"tts: {e}"); audio, spd = None, get_speed()
            if time.time() - t0 > 3: print(f"phone: call {self.id} slow tts {time.time() - t0:.1f}s for {len(text)} chars", flush=True)
            if isinstance(brain, AgentLine): brain.spoke = time.time()
            with self.gate:   # a cut_in comes before all of this or after it
                if live:
                    if self.ended or brain is not self.brain: return
                    if not live(): return False
                    if not again: self.lines.append((self.agent, text)); self.spoken = (self.spoken + [text])[-4:]
                if self.state == "hold":
                    self.state = "talking"; self.emit("pickup", agent=self.agent)
                starts = max(time.time(), self.say_until)
                self.say_until = starts + wav_seconds(audio)
                # the rest still has to be made: until it's there the line ends when it's likely to, so that a cut in the join takes it in
                likely = self.say_until + (len(bits[1]) / 12 if len(bits) > 1 else 0)
                self.voiced = (self.voiced + [(text, starts, likely)])[-6:]
                if audio and (self.study or self.ear and self.ear.want):
                    a = to16k(audio)
                    if a is not None: self.voiced_audio = {k: v for k, v in self.voiced_audio.items() if any(k == s for _, s, _ in self.voiced)} | {starts: a}
                if self.stopped and audio and not again:
                    self.waits.append(round(time.time() - self.stopped, 2))
                    steps = ", ".join(f"{k} {t - self.stopped:.2f}" for k, t in sorted(self.step.items(), key=lambda x: x[1]))
                    print(f"phone: call {self.id} answered {self.waits[-1]:.2f}s after they stopped, with {len(text.split())} words ({steps})", flush=True)
                    self.stopped = None
                self.emit("say", text=text, agent=self.agent, audio=audio, speed=spd, **({"line": starts} if len(bits) > 1 else {}))
                self.open = starts if len(bits) > 1 else None
                stops = self.stops   # counted as the first sentence goes out: a cut before that isn't a cut of this line
            if len(bits) > 1: self.say_rest(bits[1], brain, starts, stops, spd)

    def say_rest(self, rest, brain, starts, stops, spd):
        """The rest of a study line whose first sentence is on its way (say, under self.saying). One line everywhere else: one caption,
        one entry in voiced with all of its sound, so a cut or an echo in either part is handled as for a line made whole. Not said if
        the person cut in meanwhile (self.stops): the cut holds the whole line, and resume_cut says it from the start if it was an echo."""
        import numpy as np
        try: audio = base64.b64encode(tts_wav(rest, speed=spd)).decode()
        except Exception as e: self.note(f"tts: {e}"); audio = None
        with self.gate:
            self.open = None
            if self.stops != stops or self.ended or brain is not self.brain: return
            at = max(time.time(), self.say_until) if audio else self.say_until
            quiet = at - self.say_until
            if audio: self.say_until = at + wav_seconds(audio)
            self.voiced = [(t, s, self.say_until if s == starts else e) for t, s, e in self.voiced]
            if not audio: self.emit("say", text="", more=True, line=starts, agent=self.agent, audio=None, speed=spd); return   # the page: nothing more comes
            a, b = self.voiced_audio.get(starts), to16k(audio)
            if a is not None and b is not None: self.voiced_audio[starts] = np.concatenate([a, np.zeros(int(quiet * 16000), a.dtype), b])
            self.emit("say", text="", more=True, line=starts, agent=self.agent, audio=audio, speed=spd)

    def echo_sound(self, pcm, began):
        """Study call: how much this turn (16 kHz pcm16) sounds like the line it cut off, coming back through the mic (echo_score);
        None if it cut nothing, or the line was said again already (a person speaking over a loud echo is dropped once at most)."""
        import numpy as np
        at, cut = self.cut or (0.0, [])
        if not self.study or at < began - 1.0: return None
        best = None
        for t, s0, e in self.voiced:
            a = self.voiced_audio.get(s0)
            if a is None or t in self.resaid or not (s0 < at and e > at - 2.0): continue   # playing at the cut, or just before it
            upto = int(min(at - s0, len(a) / 16000) * 16000)   # by the server's clock: the browser plays it a little later
            line = a[max(0, upto - 5 * 16000): upto + 8000]
            sc = echo_score(np.frombuffer(pcm, "<i2").astype("float32") / 32768, line)
            best = sc if best is None else max(best, sc)
        return best

    def resume_cut(self, began):
        """A study turn was dropped as the tutor's own echo, or gave no words (muted as not the person's voice, or nothing heard) (POST
        /turn). That turn had also cut the voice off: the browser stopped it
        and dropped the rest, so the line was never heard to the end and the tutor, which thinks it said it, went quiet. Say the lines
        that cut stopped once more, each at most once per call. Lines said again, [] if the cut wasn't this turn's."""
        at, cut = self.cut or (0.0, [])
        if at < began - 1.0: return []   # no cut during this turn: the voice wasn't stopped, nothing to say again
        self.cut = None
        again = [t for t in cut if t not in self.resaid]
        self.resaid = (self.resaid + again)[-8:]
        for t in again: self.say(t, self.brain, again=True)
        return again

    def stay_cut(self):
        """Study call: the person's own words came, so the lines they cut off are over. Without this a cut line still counted as playing until
        its sound would have ended, and a noise over the tutor's next line brought the old one back too (resume_cut)."""
        with self.gate:
            at, cut = self.cut or (0.0, []); self.cut = None
            self.voiced = [(t, s, min(e, at) if t in cut else e) for t, s, e in self.voiced]

    # live talk (talk.py) ---------------------------------------------------
    def listen_live(self, ear=True):
        """An ordinary call: the page streams its mic to an Ear. Without the models for it, or on a real phone line (ear=False), whole
        turns come in, as on study calls."""
        self.mouth = talk.Mouth(self, held=lambda: bool(self.ear and (self.ear.holds() or self.hushed and self.ear.seg)), soon=lambda: bool(self.ear and self.ear.soon()))
        if not ear or not talk.ready(): return
        try: import speaker; ref = speaker.refs().get("browser")
        except Exception as e: self.note(f"voice check off: {type(e).__name__}: {e}"); ref = None
        self.ear = talk.Ear(self, ref)
        t = threading.Timer(NO_MIC_S, self.no_mic); t.daemon = True; t.start()

    def no_mic(self):
        """The page shows what is wrong with its mic. Someone who isn't looking at it hears it here."""
        if self.ended or not self.ear or self.ear.pieces or self.muted: return
        print(f"phone: call {self.id} has had no sound from the mic for {NO_MIC_S}s", flush=True)
        self.own_voice("No sound is reaching me from your microphone. Please look at the call on your screen.")

    def keep(self, a):
        import numpy as np
        keep_turn(self.id, (np.clip(a, -1, 1) * 32767).astype("<i2").tobytes(), tag="live-")

    def cut_in(self):
        """The person talks over the agent, in real words: the voice stops now. Whether that was a turn shows when it ends: take_turn or carry_on."""
        with self.gate:
            self.voice_at = now = time.time(); self.hushed = True; self.stops += 1
            self.cut = (now, [t for t, _, e in self.voiced if e > now])
            self.say_until = min(self.say_until, now)
            self.emit("stop")

    def cut_off(self, tell=False):
        """The page stopped the voice (/interrupt), or is told to: a tap on Look now sent words (/turn). Returns the lines it stopped."""
        self.voice_at = now = time.time()
        with self.gate:   # before the rest of a line goes out (say_rest) or after it
            self.stops += 1
            self.cut = (now, stopped := [t for t, s, e in self.voiced if e > now or s == self.open])   # what this cut stopped (self.open: a line whose rest is still being made): said again if the cut was only an echo
            self.say_until = min(self.say_until, now)   # the browser stopped the voice: what's left of it can't come back as echo
            if tell: self.emit("stop")   # in here, so no new line can start before the page hears of it
        if self.mouth: self.mouth.clear()
        if self.study and self.brain: self.brain.cancel()
        return stopped

    def got_to(self):
        """How far the person heard the agent before they cut in: the last line's words up to there, or None if nothing was cut."""
        at, cut = self.cut or (0.0, [])
        if not cut: return None
        played = [(t, s, e) for t, s, e in self.voiced if s < at]
        if not played: return ""
        t, s, e = played[-1]; w = t.split()
        return " ".join(w[:round(len(w) * min(1, (at - s) / max(0.1, e - s)))])

    def quiet_agent(self, cut):
        """The agent stops what it was saying. Returns the note for it on how far it was heard, if it was cut off."""
        busy = self.mouth.busy(); rest = self.mouth.clear()   # first, so that no line comes after the stop
        if not cut and (self.say_until > time.time() + 0.2 or busy): self.cut_in()   # one word over the voice: enough once it proved to be a turn
        to = self.got_to()
        return f'[You were cut off. The last they heard of you: "{to}"]\n' if to else "[You were cut off before they heard any of your last answer.]\n" if to == "" or rest else ""

    def guess(self, text, cut=False):
        """The person has probably finished: the agent gets the words now and thinks while Ear waits out the quiet. Its lines are held back
        until take_turn. False where the words can't be taken back: nobody there yet, or the agent itself reads them with `phone talk`."""
        b = self.brain
        if not isinstance(b, Brain) or b.dead or b is self.leaving: return False
        note = self.guessed[1] if self.guessed else self.quiet_agent(cut)   # a second guess in one turn: the note still stands
        more = "[They hadn't finished, and nobody heard an answer. All they said:]\n" if self.guessed else ""
        self.mouth.clear(); self.guessed = (b, note); self.busy_since = time.time()
        self.step = {"words sent": self.busy_since}
        b.instead(note + more + text, sure=False); return True

    def unguess(self):
        """They went on after all."""
        if self.guessed: self.guessed[0].hush(); self.mouth.clear()

    def take_turn(self, text, cut=False, told=False):
        """The person's turn, from Ear. The agent stops what it was saying and doing and takes this in. told: it has these words already (guess)."""
        g, self.guessed = self.guessed, None
        if g and told and g[0] is self.brain and not g[0].dead:
            self.cut, self.hushed = None, False; g[0].sure()
            self.lines.append(("person", text)); self.last = time.time(); self.partial = ""; self.emit("heard", text=text)
            if g[0].open or self.mouth.busy(): self.busy_since = time.time()
            return
        note = g[1] + "[They hadn't finished, and nobody heard an answer. All they said:]\n" if g else self.quiet_agent(cut)
        if g: g[0].hush(); self.mouth.clear()
        self.cut, self.hushed = None, False
        self.heard(text, note=note)

    def carry_on(self, cut=False, ducked=False):
        """What came through the mic wasn't the person's turn (a noise, a nod, another voice): the agent goes on, from the line that was cut."""
        if ducked: self.emit("unduck")
        if cut:
            at, lines = self.cut or (0.0, []); self.cut = None
            again = [t for t in lines if t not in self.resaid]; self.resaid = (self.resaid + again)[-8:]
            self.mouth.first(again, self.brain)
        self.hushed = False

    def brain_lost(self):
        """The call's own agent died, or its login ran out of room: a new one takes over with the call so far, instead of a dead line."""
        self.lost += 1
        if self.lost > 2 or self.ended: return False
        said = "\n".join(f"{'person' if s == 'person' else 'you'}: {t}" for s, t in self.lines[-30:] if s != "system")
        self.busy_since = None
        if not self.lines or self.greeted(): self.pick_up(); return True   # nothing was said yet: the call just starts again
        self.pick_up(so_far=f"The line to the agent on this call just dropped and you take it over. The call so far:\n{said}\n",
                     first="[phone] You're on the line now. If the person's last words weren't answered, answer them; else say in a few words that you're back.")
        return True

    def filler(self, brain):
        return  # no spoken filler ("let me check"): silence beats generic sayings

    def thinking(self, on):
        self.emit("thinking", on=on)

    def heard(self, text, typed=False, note=""):
        if self.study and not typed: self.stay_cut()
        self.lines.append(("person", text)); self.last = time.time(); self.partial = ""
        self.emit("heard", text=text, **({"typed": True} if typed else {}))
        if self.mouth:
            with self.cv:
                b = self.brain
                if not b or b.dead or b is self.leaving: self.on_hold.append(text); return
            if not note: self.mouth.clear()   # typed, or a whole turn from a phone line or an older page
            if not isinstance(b, AgentLine): self.busy_since = time.time()
            self.step = {"words sent": time.time()}
            return b.instead(note + text)
        if self.brain and not self.brain.dead and self.state != "hold":
            if not isinstance(self.brain, AgentLine): self.busy_since = time.time()  # the agent's own turn isn't ours to wait on
            if typed and isinstance(self.brain, study.StudyBrain): self.brain.send(text, typed=True)
            else: self.brain.send(text)

    def turn_done(self, brain):
        if brain is not self.brain: return
        self.busy_since = None
        self.emit("turn_done")
        if self.pending: p, self.pending = self.pending, None; self._do_transfer(*p)

    def brain_exit(self, brain):
        if brain is self.brain and not self.ended and not self.pending and (self.state != "hold" or self.mouth and brain is not self.leaving):
            self.note("brain exited")
            if self.mouth and self.brain_lost(): return
            self.emit("error", text="The line dropped on our side.")

    def post_env(self):
        """The env for this call's own `hive post --as phone`: a limited sign-in's call posts via limited, so the memory wall counts it outside
        (core/memory.py outside(); phone is INSIDE as the person's own) and the agent it wakes starts without their saved facts."""
        return {**os.environ, **({"HIVE_POST_VIA": "limited"} if self.limited else {})}

    # transfer ------------------------------------------------------------
    def has_line(self, name):
        """NAME is on the line now, and hasn't handed the call on."""
        b = self.brain
        return bool(b and not self.ended and b.name == name and b is not self.leaving)

    def transfer(self, to, why, by=None):
        """Asked from inside the brain's own Bash call: go on hold now, swap brains when its turn ends. False: it was asked on half a sentence.
        by: only while that agent has the line, else NotYours (a sandboxed agent's own socket says who it is)."""
        if by is not None and not self.has_line(by): raise NotYours
        while self.ear and self.ear.soon() and not self.ended: time.sleep(0.05)   # until the turn is over, or they go on
        if self.guessed: return False
        if self.mouth: self.mouth.drain(6)   # "I'll put you through" is heard before the music
        with self.saying:   # waits for a sentence still in TTS, so it reaches the person before the hold
            if by is not None and not self.has_line(by): raise NotYours   # it changed hands while we waited
            self.state, self.leaving = "hold", self.brain
            self.emit("hold", agent=to, why=why)
        self.lines.append(("system", f"transferred to {to}: {why}"))
        if self.busy_since: self.pending = (to, why)
        else: self._do_transfer(to, why)

    def _do_transfer(self, to, why):
        old = self.brain
        self.brain = None
        if old: threading.Thread(target=old.stop, daemon=True).start()
        self.agent = to
        self.thread = (self.ring or {}).get("thread") or thread_of(to) or self.thread
        if to == "new": self.pick_up()
        elif to.lower() in RECEPTION_NAMES: self.brain = self.start_brain(lambda: brain_for(self, "Hive", "[phone] The person was put back through to you, the front desk. Pick up in a few words."))
        else: self.summon(to, f"put through by {old.name if old and old.name != 'phone' else 'the front desk'}: {why or 'no reason given'}")

    def greeted(self):
        """The hello was the last thing said."""
        return [t for s, t in self.lines if s != "system"][-1:] == [HELLO]

    def pick_up(self, so_far="", first=None):
        """A new agent of the call's own answers, at once: on the call's thread, or on a thread opened for it. It is an agent like any other
        (Brain's register): it shows in `hive who`, and a post to it after the call wakes it with this call in its memory.
        The hello doesn't wait for it (HELLO), unless there is something to answer already: words said on hold, or a call taken over (first)."""
        sp, self.spare = self.spare, None
        self.agent = name = sp.name if sp else fresh_name(); self.summoned = None; soon = None
        reg = None if self.quiet and not self.limited else {"post": f"phone call {self.id}"}
        about = so_far + (f"They called thread {self.thread}. " if self.thread else "They called without naming a thread or an agent. ")
        if self.thread and not self.limited: about += "Its last posts, newest last (hive read has the rest):\n" + recent_posts(self.thread) + "\n"
        elif self.thread: about += f"Read it first, one quick look: hive read --thread {self.thread}"
        elif reg is not None:
            soon = threading.Event()
            def opened():
                try: self.thread = self.open_thread(name)
                finally: reg["thread"] = self.thread; soon.set()
            if self.limited: opened()   # its record says whose words it carries: complete before it starts
            else: reg["thread_soon"] = soon; threading.Thread(target=opened, daemon=True).start()
        if reg is not None: reg.setdefault("thread", self.thread)
        hello = not first and not self.on_hold
        first = GREETED if hello else first or "[phone] The person is on the line. Say hi in a few words and answer what they said."
        if sp: first = f"[about this call] {about.strip()}\n{first}"   # it was started before the call: its rules couldn't say this
        b = self.start_brain(lambda: Brain(self, name, SPEAK_RULES + NEW_AGENT.format(name=name, about=about), first=first, register=reg, unheard=hello, spare=sp))
        if b and hello and not self.greeted(): self.mouth.put(HELLO, b) if self.mouth else self.say(HELLO, b)
        self.pass_on(b)
        return b

    def pass_on(self, b):
        """What the person said while nobody was there."""
        with self.cv: said, self.on_hold = self.on_hold, []
        if not b or not said: return
        if isinstance(b, AgentLine): return b.instead(" ".join(said))
        if getattr(b, "unheard", False):   # they spoke as it was being started: that is answered, not greeted
            if self.mouth: self.mouth.clear()
            return b.instead("[said before you picked up] " + " ".join(said))
        b.send("[said before you picked up] " + " ".join(said))

    def open_thread(self, name):
        try: r = subprocess.run(["hive", "post", "--as", "phone"], input=f"A phone call. `{name}` picked up; the transcript follows when it ends.", text=True, timeout=30, capture_output=True, env=self.post_env())
        except (OSError, subprocess.SubprocessError) as e: self.note(f"thread: {e}"); return None
        t = r.stdout.strip().split("\n")[0]
        if re.fullmatch(r"[0-9a-f]{12}", t): return t
        self.note(f"thread: {r.stderr.strip()[:300]}")

    # the agent itself --------------------------------------------------------
    def summon(self, name, why, thread=None, wait=True):
        """Ask agent NAME (or a new agent on THREAD, name "new") to come to the phone itself. The post reaches a running agent at
        its next step (the inbox hook) and wakes a sleeping one (the starter). The person hears hold music meanwhile.
        wait=False: come back at once and post behind it. The post took seconds on a busy machine, and the page got its call only after it."""
        self.state, self.agent = "hold", name
        if thread: self.thread = thread
        self.summoned = (name, time.time()); self.known.add(name)
        self.emit("hold", agent=name if name != "new" else "a new agent", why=why)
        self.lines.append(("system", f"calling {name if name != 'new' else 'a new agent on this thread'}: {why}"))
        if wait: return self.post_summon(name, why)
        self.asked.clear(); threading.Thread(target=self.post_summon, args=(name, why), daemon=True).start()

    def post_summon(self, name, why):
        summoned = self.summoned
        if name != "new": open_door(name)   # before the post: a running agent picks up within seconds of it
        # Short on purpose: it lands in the board and the agent's context on every call. How to talk and the call so far come from `phone answer`.
        text = f"{'Someone on a limited sign-in' if self.limited else 'The person'} is calling you on the phone ({why}). They're waiting, pick up now: phone answer {self.id}"
        argv = ["hive", "post", "--as", "phone", "--to", name] + (["--model", BRAIN_MODEL] if name == "new" else []) + (["--thread", "phone-test" if self.quiet else self.thread] if self.thread or self.quiet else [])
        try:
            r = subprocess.run(argv, input=text.replace("@", "＠"), text=True, timeout=30, capture_output=True, env=self.post_env())
            if r.returncode: self.note(f"summon post: {r.stderr.strip()[:300]}")
            elif not self.thread and not self.quiet and re.fullmatch(r"[0-9a-f]{12}", r.stdout.strip().split("\n")[0]):
                self.thread = r.stdout.strip().split("\n")[0]  # a post with no thread starts one under its own id: the call's thread
        except (OSError, subprocess.SubprocessError) as e: self.note(f"summon post: {e}")
        finally: self.asked.set()
        threading.Timer(SUMMON_S, self._no_answer, args=(summoned,)).start()

    def start_brain(self, make):
        """make(), or None and the call ended where it can't start: the person isn't left on hold for a brain that never comes."""
        try: b = make()
        except Exception as e:
            self.note(f"no brain: {type(e).__name__}: {e}"); box = isinstance(e, NoBox)
            why = ("this machine is too busy to start one. Try again in a minute." if e.args[1:] == (True,) else "the sandbox agents run in isn't working on this machine. The Hive's settings page says why.") if box else "the agent couldn't start."
            self.emit("error", text="Nobody can pick up: " + why)
            self.end("nobody could pick up"); return None
        self.brain = b; self.known.add(getattr(b, "name", None))
        if self.ended: threading.Thread(target=b.stop, daemon=True).start()   # hung up while it started: end() may have seen no brain to stop
        return b

    def _no_answer(self, summoned):
        """Nobody answers a call to a named agent with a copy: the call waits for that agent. A new agent on a thread (not a copy of
        anyone) gets the front-desk brain after SUMMON_S."""
        if self.ended or self.summoned is not summoned or self.brain: return
        name = summoned[0]
        if name == "new":
            self.lines.append(("system", f"no new agent picked up in {SUMMON_S}s; one started for the call answered")); self.pick_up()
            return
        self.hold_say("Still here. They'll be right with you.")
        threading.Timer(max(1, SUMMON_LONG_S - SUMMON_S), self._give_up, args=(summoned,)).start()

    def hold_say(self, text):
        """The phone's own short voice on hold (not an agent): spoken over the music, state stays on hold."""
        self.own_voice(text, lambda: not self.brain)

    def own_voice(self, text, still=lambda: True):
        with self.saying:
            if self.ended or not still(): return
            self.lines.append(("phone", text))
            spd = get_speed()
            try: audio = base64.b64encode(tts_wav(text, speed=spd)).decode()
            except Exception as e: self.note(f"tts: {e}"); audio = None
            self.emit("say", text=text, agent="phone", audio=audio, speed=spd)

    def _give_up(self, summoned):
        if self.ended or self.summoned is not summoned or self.brain: return
        name = summoned[0]; self.summoned = None
        self.hold_say(f"{name} hasn't picked up. I've left them a note on the board that you called, and they'll get back to you. You can hang up now.")
        argv = ["hive", "post", "--as", "phone", "--to", name] + (["--thread", self.thread] if self.thread and not self.quiet else [])
        try:
            subprocess.run(argv, input=(f"Someone on a limited sign-in called you and waited {SUMMON_LONG_S // 60} min; you didn't pick up. Answer in this thread when you can." if self.limited else f"The person called you and waited {SUMMON_LONG_S // 60} min; you didn't pick up. Reach them again with `hive post` or `phone ring` when you can."), text=True, timeout=30, capture_output=True, env=self.post_env())
        except (OSError, subprocess.SubprocessError) as e: self.note(f"left-message post: {e}")
        self.lines.append(("system", f"{name} never picked up; message left on the board"))
        self.end(f"{name} never picked up")

    def answer(self, name, own=False):
        """The agent itself picks up (from `phone answer`). own: only the agent that is being called may."""
        with self.cv:
            if self.ended: return "ended"
            if isinstance(self.brain, AgentLine) and not self.brain.dead: return "taken" if self.brain.name != name else "ok"
            if self.brain or not self.summoned or own and self.summoned[0] != name: return "taken"
            self.summoned, self.agent = None, name
            self.brain = AgentLine(self, name)
        self.lines.append(("system", f"{name} picked up")); self.pass_on(self.brain)
        return "ok"

    # end -----------------------------------------------------------------
    def taken_words(self, line):
        with self.cv:
            out, line.heard = line.heard, []
        return out

    def person_talking(self, line):
        """Before a goodbye: words the agent hasn't read yet, or the person speaking right now. A call never ends on them (the person, 2026-11-06, post 11061803e095). A dict for the agent, or None."""
        if line.heard: return {"hung_up": False, "heard": self.taken_words(line)}
        if self.stt_busy or (self.ear and self.ear.talking()) or time.time() - self.voice_at < HANGUP_QUIET_S: return {"hung_up": False, "speaking": True}
        return None

    def end_when_quiet(self, name, line):
        """The agent's hang-up, after its goodbye: end once that has played and the person stays quiet. If they say anything, the call stays on and the agent gets the words.
        After HANGUP_WAIT_S of sound with no words at all it's noise on the line, and the call ends."""
        t0 = time.time()
        while time.time() - t0 < HANGUP_WAIT_S:
            if self.ended or self.brain is not line: return {"hung_up": True}
            if line.heard: return {"hung_up": False, "heard": self.taken_words(line)}
            t = time.time()
            if not self.stt_busy and not (self.mouth and self.mouth.busy()) and not (self.ear and self.ear.talking()) and t >= self.say_until + HANGUP_GRACE_S and t - self.voice_at >= HANGUP_QUIET_S: break
            time.sleep(0.1)
        else:
            if self.partial: return {"hung_up": False, "speaking": True}
        self.end(f"{name} hung up")
        return {"hung_up": True}

    def end(self, why="hung up"):
        if self.ended: return
        self.ended, self.state = True, "ended"; aside()
        self.emit("end", why=why)
        if self.ear: self.ear.close(); print(f"phone: call {self.id} ended ({why}): {self.ear.came_in()}", flush=True)
        if self.brain: threading.Thread(target=self.brain.stop, daemon=True).start()
        threading.Thread(target=self.post_transcript, daemon=True).start()

    def log_history(self):
        """One line per finished call in ~/.hive/phone-calls.jsonl, for the call page's recent list. Not for test calls, and not for
        study calls: what a student says to the tutor goes to its thread only, never a list any sign-in can open (DESIGN 6)."""
        if self.quiet or self.study: return
        ls = [[s, t] for s, t in self.lines if s != "system"][-200:]
        rec = {"id": self.id, "agent": self.agent, "thread": self.thread, "started": self.started, "ended": time.time(), "lines": ls, "waits": self.waits}
        try:
            f = Path.home() / ".hive" / "phone-calls.jsonl"
            with open(f, "a") as fh: fh.write(json.dumps(rec) + "\n")
        except OSError as e: self.note(f"history: {e}")

    def post_transcript(self):
        self.asked.wait(35)   # hung up while the summon was still being posted: that post names the thread
        self.log_history()
        if self.quiet: return
        spoken = [(s, t) for s, t in self.lines if s != "system" or True]
        if not any(s == "person" for s, _ in spoken): return
        mins = max(1, round((time.time() - self.started) / 60))
        body = f"{'Study call' if self.study else 'Phone call'}, about {mins} min" + (f", answered from {self.ring['from']}'s ring" if self.ring else "") + (", from a limited sign-in" if self.limited else "") + ". Transcript:\n\n"
        body += "\n".join(f"{'person' if s == 'person' else s}: {t}" if s != "system" else f"({t})" for s, t in spoken)
        agents = [a for a in dict.fromkeys(s for s, _ in spoken if s not in ("person", "system", "Hive"))]
        thread = self.thread or (self.ring or {}).get("thread") or (thread_of(agents[-1]) if agents else None)
        argv = ["hive", "post", "--as", "phone"] + (["--thread", thread] if thread else [])
        b = self.brain   # the call's own agent went to sleep with the call: woken to do what it promised, unless hardly a word was said
        if getattr(b, "register", None) is not None and sum(len(t.split()) for s, t in spoken if s == "person") >= 5:
            argv += ["--to", b.name]; body += "\n(The call is over. Do now what you said on it you would do, and post the result here. If nothing is left to do, just stop.)"
        try: subprocess.run(argv, input=body.replace("@", "＠"), text=True, timeout=60, capture_output=True, env=self.post_env())
        except (OSError, subprocess.SubprocessError) as e: self.note(f"post: {e}")

    def view(self):
        return {"id": self.id, "agent": self.agent, "thread": self.thread, "state": self.state, "started": self.started,
                "partial": self.partial, "lines": self.lines[-50:]}


def recent_posts(thread, n=10, room=6000):
    """The thread's last posts for an agent that has just picked up, so it needn't look them up while the person waits."""
    try: r = subprocess.run(["hive", "read", "--thread", thread], text=True, timeout=10, capture_output=True)
    except (OSError, subprocess.SubprocessError): return "(couldn't be read)"
    return r.stdout.strip()[-room:] or "(empty)"


def brain_for(call, name, first):
    """A brain speaking as NAME: a fork of that agent's own session if it has one, else a stand-in that reads its thread."""
    if name.lower() in RECEPTION_NAMES:
        if not study.core_sandbox().on(): return Brain(call, "phone", RECEPTION, first=first)
        # In the sandbox its posts go out under the name of its box, and `phone` counts as the person's own side: it gets an agent's name
        return Brain(call, fresh_name(), RECEPTION, first=first, register=None if call.quiet and not getattr(call, "limited", False) else {"thread": call.thread, "post": f"phone call {call.id}"})
    st = None if getattr(call, "limited", False) else last_start(name)   # G1d: a limited sign-in's call gets no copy of a session that may hold the person's facts
    prompt = SPEAK_RULES + f"\nYou are agent {name}, on the phone with the person. This is a copy of your session; the original you keeps running. Things you agree to do, do now during the call or post to your thread before it ends."
    if st and st.get("harness", "claude-code") == "claude-code":
        login = str(Path(st.get("login") or best_login()).expanduser())
        if login_shut(login):
            to = best_login()
            if copy_session(st["session"], login, to): login = to
        return Brain(call, name, prompt, resume=st["session"], login=login, first=first)
    return Brain(call, name, prompt + f"\nAgent {name} has no session to copy, so you stand in for it: `hive read` its thread first (one quick look) to know what it was doing.", first=first)


SPARE = os.environ.get("PHONE_SPARE", "0") != "0"   # an agent waits for the next call (Spare). Off unless set: it costs about 200 MB of memory all day
SPARE_S = 3600      # s: then another takes its place
SPARE_BOOT_S = 3    # s it gets to start, before its program code is held
SPARE_REST = 600    # s without one after one died by itself within a minute
_spare, _spare_not = None, 0.0


def take_spare():
    """The waiting agent if it can take a call, else None."""
    global _spare
    with _glock: s, _spare = _spare, None
    if s and not s.good(): threading.Thread(target=s.stop, daemon=True).start(); s = None
    return s


def keep_spare():
    """Between calls: an agent waits for the next one, with its program code held in memory. An agent takes 1 s to start, and on 2026-12-30, with the machine
    short of memory, up to 23 s: the caller's first two questions got no answer. Starting it early isn't enough: Linux drops its code while it waits, and it
    was as slow as one started then. During a call none is started, and every live agent's code is held."""
    global _spare, _spare_not
    live = [c for c in list(CALLS.values()) if not c.ended]
    for c in live:
        if isinstance(c.brain, Brain) and not c.brain.unheard: c.brain.hold()
    s, now = _spare, time.time()
    if s:
        if s.good(): warm.hold_other(s.p.pid); return
        if s.p.poll() is not None and now - s.born < 60:
            _spare_not = now + SPARE_REST; print(f"phone: the waiting agent ended by itself ({s.p.returncode}): none for {SPARE_REST // 60} minutes", flush=True)
        with _glock:
            mine = _spare is s
            if mine: _spare = None
        if mine: s.stop()   # else a call took it just now
    if live or not SPARE or now < _spare_not or study.core_sandbox().on(): return
    s = Spare(); time.sleep(SPARE_BOOT_S); n = warm.hold_other(s.p.pid)
    with _glock: _spare = s
    print(f"phone: {s.name} waits for the next call on {Path(s.login).name}, {n * warm.PAGE >> 20} MB of its program code held in memory", flush=True)


def start_call(ring_id=None, to=None, quiet=False, thread=None, limited=False, ear=True):
    """A call to agent TO itself, or answering a ring (that agent itself): they're on hold until it picks up. Any other call, to Hive or to
    THREAD, gets a new agent of its own that answers at once.
    limited: a limited sign-in's call (G1d), set before the first summon so that post goes out via limited."""
    ring = RINGS.pop(ring_id, None) if ring_id else None
    if to and to.lower() in RECEPTION_NAMES: to = None
    c = Call(ring=ring, spare=None if ring or to or limited else take_spare()); c.quiet = bool(quiet); c.limited = bool(limited)
    with _glock: CALLS[c.id] = c
    aside(); warm.now()
    c.state = "talking"; c.listen_live(ear)
    c.emit("connected", agent=(ring or {}).get("from") or to or ("a new agent" if thread else "Hive"))
    if ring: c.summon(ring["from"], f"you rang them ({ring['why'] or 'no reason given'}) and they picked up", ring.get("thread") or thread_of(ring["from"]), wait=False)
    elif to: c.summon(to, "they asked for you directly", thread_of(to), wait=False)
    else: c.thread = thread; threading.Thread(target=c.pick_up, daemon=True).start()
    # An agent takes 10 to 20 s to come. What is said on hold is passed on to it, so say that: music alone sounds like nobody is there.
    if ring or to: threading.Thread(target=c.hold_say, args=("They're coming to the phone now." if ring else "I'm getting them now. You can already say what it's about.",), daemon=True).start()
    return c


CHAT_EVERY_S = 2   # how often a study call looks whether its chat has a new post


def chat_watch(c, thread):
    """Keeps Call.chat, the chat a study call was started from, as it stands now (what `hive read` prints): a question set during the call is the one they are
    on (projects/study-call/eval.md, 2026-12-29). Only what was added to the board file is looked at, and `hive read` runs when a post of this chat is in it."""
    board, mine, at = HOME / "board.jsonl", re.compile(rb'"thread":\s*' + re.escape(json.dumps(thread).encode())), -1
    while not c.ended:
        try:
            size = board.stat().st_size; new = b""
            if 0 <= at < size:
                with open(board, "rb") as f: f.seek(at); new = f.read()
                new = new[:new.rfind(b"\n") + 1]; size = at + len(new)   # half a line is looked at next time
            if at < 0 or size < at or mine.search(new):
                raw = recent_posts(thread, room=60000)   # a drawing in a post is left out after this cut (study.chat_posts)
                if raw != "(couldn't be read)": c.chat, at = raw, size
            else: at = size
        except OSError:   # no board file here: read once
            if at < 0: c.chat, at = recent_posts(thread, room=60000), 0
        time.sleep(CHAT_EVERY_S)


def start_study(quiet=False, thread=None):
    """A study call (projects/study-call/DESIGN.md): the brain is a StudyBrain on the login with the most room, nobody is summoned.
    Raises study.NoLogin when no login has room."""
    c = Call(); c.quiet = bool(quiet); c.study = True; c.agent = "Tutor"; c.thread = thread
    c.key = secrets.token_urlsafe(18)
    c.brain = study.StudyBrain(c)
    with _glock:
        older = [o for o in CALLS.values() if o.study and not o.ended]
        CALLS[c.id] = c
    aside(); warm.now()
    for o in older: o.end("a new study call started")   # one live tutor at a time: a second tab or a lost page doesn't keep one running
    if thread: threading.Thread(target=chat_watch, args=(c, thread), daemon=True).start()   # read beside the call: the tutor gets it with its next look
    c.state = "talking"
    c.emit("connected", agent=c.agent, study=True)
    print(f"phone: study call {c.id} on {Path(c.brain.login).name}", flush=True)
    return c


LOOK_GAP_S = 4   # study call: the shortest gap between two Look now looks (each costs a model turn)
STUDY_UNPOLLED_S = 90   # a study page polls events every 25 s at most; past this the tab is gone and the camera with it


def reaper():
    while True:
        try: keep_spare()
        except Exception as e: print(f"phone: no agent waits for the next call: {type(e).__name__}: {e}", flush=True)
        time.sleep(15)
        reap(time.time()); aside()   # tried again here if systemd was busy
        _trim(time.time())


def reap(now):
        for c in list(CALLS.values()):
            if not c.ended and not c.study and now - c.last > 900: c.end("quiet for 15 minutes")
            if not c.ended and c.study and now - c.last > 3600: c.end("no board or words for an hour")
            if not c.ended and c.study and now - c.polled_at > STUDY_UNPOLLED_S: c.end("the page stopped listening")   # tab closed or lost
            if c.ended and now - c.last > 3600: CALLS.pop(c.id, None)
        for k, r in list(RINGS.items()):
            if now - r["at"] > RING_TTL: RINGS.pop(k, None)

# --------------------------------------------------------------------------------------------------- http


def line_answer(c, name, own=False):
    """`phone answer`: (what to answer, HTTP code). The call so far goes only to the agent that got the line."""
    r = c.answer(name, own)
    return {"result": r, "agent": c.agent, "lines": c.lines[-30:] if r == "ok" else [], "limited": c.limited}, 200


def line_listen(c, name, timeout=90.0):
    line = c.brain if isinstance(c.brain, AgentLine) and c.brain.name == name else None
    if not line: return {"heard": [], "ended": c.ended, "gone": True, "agent": c.agent}
    heard = line.take(min(110, timeout))
    return {"heard": heard, "ended": c.ended, "gone": line.dead or c.brain is not line, "agent": c.agent, "muted": c.muted}


def line_say(c, name, text, bye=False):
    """`phone talk` and, with bye, `phone hangup`."""
    line = c.brain if isinstance(c.brain, AgentLine) and c.brain.name == name else None
    if not line: return {"error": "you aren't on this call (run phone answer first, or it moved on)"}, 409
    if bye and (talking := c.person_talking(line)): return talking, 200
    for s in SENT_END.split(text):
        if speakable(s): c.mouth.put(speakable(s), line) if c.mouth else c.say(speakable(s), line)
    c.busy_since = None
    return {"ok": True, **(c.end_when_quiet(name, line) if bye else {})}, 200


class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a): pass

    def out(self, obj, code=200):
        if self.command == "POST" and not self.got: self.body()   # what an answer leaves unread would be taken for the next request
        b = json.dumps(obj).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-store"); self.end_headers(); self.wfile.write(b)

    def body(self):
        self.got = True; n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if 0 < n <= 20_000_000 else b""

    def jbody(self):
        try: return json.loads(self.body() or b"{}")
        except ValueError: return {}

    def turn(self, c, pcm, ask):
        """The words of one whole turn: they go to the agent, and the page gets them back. A turn that comes late (the network was gone) says by how much."""
        now, n = time.time() - late_by(ask), len(pcm) / 32000; cut = "own" in ask; tap = cut and c.study and "tap" in ask   # tap: the person sent it with Look now, in a study call
        ago, kept = kept_part(ask, n) if tap else (0.0, 0.0)
        began = now - (n - kept) if not kept or n - kept > 0.1 else float("inf")   # when the sound that ends now started (inf: there is only a kept part)
        try: es = None if kept else c.echo_sound(pcm, began)
        except Exception as e: es = None; c.note(f"echo_sound: {e}")
        if es is not None:
            print(f"phone: call {c.id} turn {len(pcm) / 32000:.1f}s sounds like the tutor {es:.2f}", flush=True)
            if es >= ECHO_SOUND:   # the tutor's own line through the mic, known by its sound (words of it are often misheard)
                c.lines.append(("system", "the tutor's voice came back through the mic")); c.partial = ""
                threading.Thread(target=c.resume_cut, args=(began,), daemon=True).start()
                return {"text": "", "why": "echo"}
        info = {}; text = stt(pcm, info=info, call=c.id, seen=c.windows if cut else None, cut=cut, tap=tap)
        if info.get("not_person"): c.partial = ""   # what was on screen was not the person's either
        if not text and not info.get("not_person") and len(pcm) > 32000 * 1.5 and len((c.partial or "").split()) >= 2: text = c.partial  # shown live, so don't lose it
        print(f"phone: call {c.id} turn {len(pcm) / 32000:.1f}s heard {text!r}", flush=True)
        if not c.study and (os.environ.get("PHONE_DEBUG") or (not text and len(pcm) > 32000 * 1.5) or len(pcm) > 32000 * 20 or info.get("kept", 1) < 1): keep_turn(c.id, pcm)
        a, b = info.get("at") or info.get("own") or (0.0, n)   # the words are from here to there in the sound; at, on the clock:
        at = [(now - s + x, now - s + y) for s, x, y in ((ago, a, min(b, kept)), (n, max(a, kept), b)) if x < y] if tap else None
        if text and c.study and study.echo(text, c, began, at):   # the tutor's own voice through the mic: answering it makes it repeat itself
            print(f"phone: call {c.id} turn was the tutor's own voice (echo), dropped {text!r}", flush=True)
            c.lines.append(("system", "the tutor's voice came back through the mic")); c.partial = ""
            threading.Thread(target=c.resume_cut, args=(began,), daemon=True).start()   # it also cut the voice off: finish the line
            return {"text": "", "why": "echo"}
        if text and "tap" in info:   # the page leaves the voice on at a tap: words were found, so it stops now
            if c.cut_off(tell=True): c.lines.append(("system", "the person cut in"))
        if text: threading.Thread(target=c.heard, args=(text,), daemon=True).start()
        elif c.study and began < float("inf"): threading.Thread(target=c.resume_cut, args=(began,), daemon=True).start()   # muted as not the person's voice (the
        # tutor's echo, most often: projects/study-call/tools/echo_test.py) or heard as nothing, yet it cut the voice off: finish the line
        return {"text": text}

    def call(self, cid, lim=False):
        """The call CID, or None after answering 404. A study call also needs its key (?k=) and refuses a limited sign-in (DESIGN 6)."""
        c = CALLS.get(cid)
        if (not c or c.study) and self.command == "POST" and not (c and self._key_ok(c, lim)): self.body()   # a refusal still reads the body, so it isn't parsed as the next request
        if not c: self.out({"error": "no such call"}, 404); return None
        if c.study:
            k = (parse_qs(urlparse(self.path).query).get("k") or [""])[0]
            if lim or self.headers.get("X-Hive-Via") == "limited": self.out({"error": "study calls aren't open to limited sign-ins"}, 403); return None
            if not secrets.compare_digest(k.encode(), (c.key or "").encode()): self.out({"error": "no such call"}, 404); return None
        return c

    def _key_ok(self, c, lim=False):
        k = (parse_qs(urlparse(self.path).query).get("k") or [""])[0]
        return not (lim or self.headers.get("X-Hive-Via") == "limited") and secrets.compare_digest(k.encode(), (c.key or "").encode())

    def do_GET(self):
        u = urlparse(self.path); q = parse_qs(u.query); p = u.path.rstrip("/")
        if p == "/health": return self.out({"ok": True, "models": _tts is not None})
        if p == "/settings": return self.out({"speed": get_speed(), "min": SPEED_MIN, "max": SPEED_MAX, "default": SPEED_DEFAULT})
        if p == "/rings": return self.out({"rings": sorted(RINGS.values(), key=lambda r: r["at"])})
        if p == "/history":
            if self.headers.get("X-Hive-Via") == "limited": return self.out({"calls": []})   # G1d: the person's call transcripts aren't a limited sign-in's to read
            try: rows = [json.loads(l) for l in (Path.home() / ".hive" / "phone-calls.jsonl").read_text().splitlines()[-40:]]
            except (OSError, ValueError): rows = []
            return self.out({"calls": [{**r, "lines": r["lines"][-60:]} for r in reversed(rows)][:20]})
        if p == "/calls":
            live = [c for c in list(CALLS.values()) if not c.ended]; out = {"calls": [c.view() for c in live if not c.study and (not c.quiet or q.get("all"))]}
            if self.headers.get("X-Hive-Via") != "limited": out["study"] = sum(c.study for c in live)   # how many study calls are on, never which: a restart cuts them too
            return self.out(out)
        m = re.fullmatch(r"/call/(\w+)/listen", p)
        if m and (c := self.call(m[1])):
            return self.out(line_listen(c, q.get("name", [""])[0], float(q.get("timeout", ["90"])[0] or 90)))
        m = re.fullmatch(r"/call/(\w+)/events", p)
        if m and (c := self.call(m[1])):
            c.polled_at = time.time()
            return self.out({"events": c.wait(int(q.get("after", ["0"])[0] or 0)), "state": c.state, "agent": c.agent})
        m = re.fullmatch(r"/call/(\w+)", p)
        if m and (c := self.call(m[1])): return self.out({**c.view(), "notes": c.notes[-10:]})
        if not m: self.out({"error": "not found"}, 404)

    def do_POST(self):
        self.got = False; u = urlparse(self.path); p = u.path.rstrip("/")
        lim = self.headers.get("X-Hive-Via") == "limited"   # G1d: the dash sends it for a limited sign-in; it can raise a call's limited flag, never lower it
        if p == "/call":
            b = self.jbody()
            th = str(b.get("thread") or "").strip() or None
            if b.get("study"):
                if lim: return self.out({"error": "study calls aren't open to limited sign-ins"}, 403)
                try: c = start_study(b.get("quiet"), th)
                except study.NoLogin as e: return self.out({"error": str(e)}, 503)
                c.parts = bool(b.get("parts"))
                return self.out({"id": c.id, "agent": c.agent, "key": c.key, "study": True, "again": True})   # again: a turn sent twice counts once, so the page may send one again
            if (b.get("v") if isinstance(b.get("v"), int) else 0) < PAGE_V:
                print("phone: a call from an old copy of the page: told to reload", flush=True)
                return self.out({"error": "This page is an old copy and calls don't work on it any more. Reload it, then call again.", "old": True})
            c = start_call(b.get("ring"), (b.get("to") or "").strip() or None, b.get("quiet"), th, limited=lim)
            return self.out({"id": c.id, "agent": c.agent, "live": bool(c.ear), "again": True})
        if p == "/trouble":   # the page on its microphone, for the log: also when no call came of it, or after the call
            b = self.jbody(); why, cid = (re.sub(r"\s+", " ", str(b.get(k) or ""))[:n] for k, n in (("why", 400), ("call", 12)))
            print(f"phone: call {cid or '(none)'} page says: {why}", flush=True)
            if not TROUBLE_LOG.exists() or TROUBLE_LOG.stat().st_size < 5e6:
                with open(TROUBLE_LOG, "a") as f: f.write(json.dumps({"at": time.time(), "call": cid, "why": why, "ago": b.get("ago") if isinstance(b.get("ago"), int) else 0}) + "\n")
            return self.out({"ok": True})
        if p == "/settings":
            try: return self.out({"speed": set_speed(self.jbody()["speed"])})
            except (KeyError, ValueError, TypeError): return self.out({"error": "speed: a number"}, 400)
        if p == "/ring":
            b = self.jbody(); name = str(b.get("from") or "").strip()
            if not re.fullmatch(r"[a-z0-9]{3,12}", name): return self.out({"error": "from: an agent name"}, 400)
            r = {"id": uuid.uuid4().hex[:8], "from": name, "why": str(b.get("why") or "")[:300], "thread": b.get("thread"), "at": time.time()}
            RINGS[r["id"]] = r
            if b.get("phone"):   # also ring the person's own phone (the real line)
                try: import telnyx; telnyx.dial(r["id"]); r = {**r, "phone": True}
                except Exception as e: r = {**r, "phone": False, "phone_error": str(e)[:200]}
            return self.out(r)
        if p == "/say":   # text -> wav in the call voice, for Read aloud on a reply (VOICE.md V2)
            text = str(self.jbody().get("text") or "").strip()[:4000]
            if not text: return self.out({"error": "text: what to say"}, 400)
            try: b = tts_wav(text)
            except Exception as e: return self.out({"error": str(e)[:200]}, 503)
            self.send_response(200); self.send_header("Content-Type", "audio/wav"); self.send_header("Content-Length", str(len(b)))
            self.send_header("Cache-Control", "no-store"); self.end_headers(); self.wfile.write(b); return
        if p == "/transcribe":   # dictation (VOICE.md V3): 16 kHz mono int16 from the composer -> its words, to edit before Send; nothing is posted
            pcm = self.body()
            if len(pcm) > 32000 * 600: return self.out({"error": "too long: up to 10 minutes"}, 413)
            info = {}
            try: text = stt(pcm, info=info)
            except Exception as e: return self.out({"error": str(e)[:200]}, 503)
            print(f"phone: dictation {len(pcm) / 32000:.1f}s, {len(text or '')} chars", flush=True)
            return self.out({"text": text or "", "seconds": round(len(pcm) / 32000, 1), **({"why": "not the enrolled voice"} if info.get("not_person") else {})})
        m = re.fullmatch(r"/ring/(\w+)/decline", p)
        if m: RINGS.pop(m[1], None); return self.out({"ok": True})
        m = re.fullmatch(r"/call/(\w+)/(turn|partial|text|transfer|end|interrupt|answer|say|hangup|mute|playback|frame|mode|mic)", p)
        if not m: return self.out({"error": "not found"}, 404)
        c = self.call(m[1], lim)
        if not c: return
        if lim: c.limited = True   # sticky: once a limited sign-in has spoken on a call, the rest of it is theirs too
        if c.ended: return self.out({"error": "call ended"}, 410)
        if m[2] == "mic":   # a live call: the next piece of the mic. at: its first sample's place in the call; play: seconds of the agent's voice the page still has to play
            # plain=1: the second half of the body is the same moments without the browser's echo remover. The answer's "plain" says whether to go on sending it
            pcm = self.body(); q = parse_qs(u.query)
            if not c.ear: return self.out({"error": "this call takes whole turns"}, 409)
            try: at, play = max(0, int(q["at"][0])), float((q.get("play") or ["0"])[0])
            except (KeyError, ValueError): return self.out({"error": "at: the first sample's place"}, 400)
            pcm, plain = (pcm[:len(pcm) // 2], pcm[len(pcm) // 2:]) if "plain" in q else (pcm, None)
            return self.out({"ok": True, "have": c.ear.feed(at, pcm, play, "end" in q, plain), "plain": c.ear.want})
        if m[2] == "turn":
            pcm = self.body(); ask = parse_qs(u.query); tid = (ask.get("id") or [""])[0]
            if (ask.get("b") or [""])[0] not in ("", str(len(pcm))): return self.out({"error": "the sound was cut off on the way"}, 503)   # the page sends it again
            if tid:
                with TURN_LOCK: had = c.turns.get(tid); mine = c.turns.setdefault(tid, {"done": threading.Event(), "out": None})
                if had:   # it came through the first time and the answer got lost: the same answer, and no second question
                    had["done"].wait(TURN_WAIT_S); return self.out(had["out"] or {"busy": True})
                try: r = self.turn(c, pcm, ask); mine["out"] = r
                except BaseException: c.turns.pop(tid, None); raise   # it was not taken: the next try starts afresh
                finally: mine["done"].set()
                return self.out(r)
            return self.out(self.turn(c, pcm, ask))
        if m[2] == "partial":
            c.voice_at = time.time()
            info = {}; ask = parse_qs(u.query)
            if "where" in ask: return self.out({"own": voice_at(self.body(), c.id, c.windows)})
            text = stt(self.body(), partial=True, info=info, call=c.id, seen=c.windows if "own" in ask else None, cut="cut" in ask)
            c.voice_at = time.time()
            if text is not None and c.state != "hold": c.partial = text; c.emit("partial", text=text)
            return self.out({"text": text, "own": info.get("own")} if "own" in ask else {"text": text})
        if m[2] == "text":
            text = str(self.jbody().get("text") or "").strip()[:2000]
            if text: threading.Thread(target=c.heard, args=(text,), kwargs={"typed": True}, daemon=True).start()
            return self.out({"text": text})
        if m[2] == "mute":
            c.muted = bool(self.jbody().get("muted"))
            with c.cv: c.cv.notify_all()   # an agent waiting on the person's words gets back to its work
            return self.out({"ok": True, "muted": c.muted})
        if m[2] == "playback":   # the browser couldn't play the voice its usual way: the watchdog reads this file (check_phone_voice)
            why = str(self.jbody().get("why") or "")[:200]
            print(f"phone: call {c.id} browser refused the voice: {why}", flush=True)
            with open(PLAYBACK_LOG, "a") as f: f.write(json.dumps({"at": time.time(), "call": c.id, "why": why}) + "\n")
            return self.out({"ok": True})
        if m[2] == "interrupt":
            c.lines.append(("system", "the person cut in")); c.cut_off()
            return self.out({"ok": True})
        if m[2] == "frame":   # study call: one JPEG of the board (DESIGN 3); kept in memory only
            if not c.study: self.body(); return self.out({"error": "not a study call"}, 400)
            jpeg = self.body()
            if not jpeg.startswith(b"\xff\xd8") or len(jpeg) > 2_000_000: return self.out({"error": "body: one JPEG under 2 MB"}, 400)
            q = parse_qs(u.query)
            try: n = int((q.get("n") or ["0"])[0])
            except ValueError: n = 0
            why = (q.get("why") or ["settled"])[0]
            c.last = time.time()
            if (q.get("b") or [""])[0] not in ("", str(len(jpeg))):   # half a picture (the Wi-Fi dropped while it was sent): the page sends the whole one again
                return self.out({"error": "the picture was cut off on the way"}, 400)
            if n and (n, why) in c.pics: return self.out({"ok": True, "n": n})   # it came through the first time: no second look at it
            if n and c.brain and not c.brain.dead: c.pics.add((n, why))
            if why == "look":   # Look now: at most one asked look per LOOK_GAP_S; a quicker tap still updates the board the tutor holds
                if c.last - c.look_at < LOOK_GAP_S: why = "keep"
                else: c.look_at = c.last
            if c.brain and not c.brain.dead: c.brain.look(n, jpeg, why)
            return self.out({"ok": True, "n": n})
        if m[2] == "mode":
            if not c.study: self.body(); return self.out({"error": "not a study call"}, 400)
            mode = str(self.jbody().get("mode") or "")
            if mode not in study.MODES: return self.out({"error": "mode: voice, card or quiet"}, 400)
            c.mode = mode; c.emit("mode", mode=mode); return self.out({"ok": True, "mode": mode})
        if c.study and m[2] in ("transfer", "answer", "say", "hangup"): self.body(); return self.out({"error": "not on a study call"}, 400)
        if m[2] == "transfer":
            b = self.jbody(); to = str(b.get("to") or "").strip()
            if not to: return self.out({"error": "to: an agent name"}, 400)
            if c.transfer(to, str(b.get("why") or "")[:300]) is False: return self.out({"error": "they went on talking: hear them out first"}, 409)
            return self.out({"ok": True, "to": to})
        if m[2] == "end":
            c.end(); return self.out({"ok": True})
        if m[2] in ("answer", "say", "hangup"):   # the agent itself on the line (phone answer / talk / hangup)
            b = self.jbody(); name = str(b.get("name") or "").strip()
            return self.out(*(line_answer(c, name) if m[2] == "answer" else line_say(c, name, str(b.get("text") or ""), m[2] == "hangup")))


def voice_check():
    """Ready before the first call. Any trouble (or no speaker.py: a release has none) leaves it to the first look, as before."""
    try: import speaker; return speaker.load()
    except Exception as e: print(f"phone: the voice check isn't ready yet: {type(e).__name__}: {e}", flush=True); return False


def serve():
    t0 = time.time(); models(); talk.load(); cleaner.load(); voice_check(); fixed_sound(HELLO); print(f"phone: models ready in {time.time() - t0:.1f}s, listening on {SOCK}", flush=True)
    aside(); threading.Thread(target=reaper, daemon=True).start()
    warm.start(lambda: any(not c.ended for c in list(CALLS.values())))
    threading.Thread(target=first_sample, daemon=True).start()
    try: import telnyx   # the optional real phone line: only where telnyx.py is installed beside this file
    except ImportError: telnyx = None
    try: telnyx and telnyx.serve_public(sys.modules[__name__])
    except Exception as e: print(f"phone: real line off: {e}", flush=True)
    SOCK.parent.mkdir(mode=0o700, parents=True, exist_ok=True); SOCK.unlink(missing_ok=True)
    old = os.umask(0o177)
    try: srv = Server(str(SOCK), H)
    finally: os.umask(old)
    os.chmod(SOCK, 0o600); srv.serve_forever()


class Server(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True
    def get_request(self):
        conn, _ = self.socket.accept()
        return conn, ("local", 0)   # BaseHTTPRequestHandler expects a (host, port) address


class Door(Server):
    """One sandboxed agent's own way in to its calls: phone.sock in its socket folder (open_door)."""
    def __init__(self, *a): self.slots = threading.BoundedSemaphore(16); super().__init__(*a)

    def process_request(self, request, addr):
        if not self.slots.acquire(blocking=False): return self.shutdown_request(request)   # a box can't use up this service's threads
        try: super().process_request(request, addr)
        except BaseException: self.slots.release(); raise

    def process_request_thread(self, request, addr):
        try: super().process_request_thread(request, addr)
        finally: self.slots.release()

    def handle_error(self, request, addr): pass   # it hung up on us


class DoorH(BaseHTTPRequestHandler):
    """What a sandboxed agent may ask: to answer the call that rings for it, and to talk, listen, hang up or transfer while it has the line. One
    request a connection. Its name is its socket's. Another agent's call and a call that never was get the same answer."""
    timeout = 30
    def log_message(self, *a): pass

    def out(self, obj, code=200):
        b = json.dumps(obj).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)

    def do_GET(self): self.ask({"listen"})
    def do_POST(self): self.ask({"answer", "say", "hangup", "transfer"})

    def ask(self, may):
        me = self.server.agent; m = re.fullmatch(r"/call/([0-9a-f]{1,32})/([a-z]+)", urlparse(self.path).path)
        if not m or m[2] not in may: return self.out({"error": "that doesn't work from in the sandbox: only answer, talk, listen, hangup and transfer do, on your own call"}, 403)
        try:
            n = int(self.headers.get("Content-Length") or 0)
            if not 0 <= n <= 20_000:
                self.out({"error": "too long: 20,000 bytes at most"}, 413); self.connection.settimeout(1)
                try: self.rfile.read(min(max(n, 0), 1_000_000))   # the sender may still be sending: closing on it now is a broken pipe there, not this answer
                except OSError: pass
                return
            b = json.loads(self.rfile.read(n) or b"{}"); assert isinstance(b, dict)
        except (ValueError, AssertionError): return self.out({"error": "not JSON"}, 400)
        c = CALLS.get(m[1])
        if not c or c.study or me not in c.known: return self.out({"error": "that isn't a call for you"}, 404)
        if m[2] == "answer": return self.out(*line_answer(c, me, own=True))
        if c.ended and m[2] != "listen": return self.out({"error": "call ended", "ended": True}, 410)
        if m[2] == "listen": return self.out(line_listen(c, me))
        if m[2] != "transfer": return self.out(*line_say(c, me, str(b.get("text") or ""), m[2] == "hangup"))
        to = str(b.get("to") or "").strip(); low = to.lower()
        if low == "new" or low in RECEPTION_NAMES: to = low
        elif study.core_sandbox().JUDGE.fullmatch(to) or not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,63}", to) or not last_start(to):
            return self.out({"error": "no agent has that name: `hive who` lists them"}, 404)
        if to == me: return self.out({"error": "that's your own name"}, 409)   # each transfer posts as `phone`, so an agent could wake itself with it for ever
        # WHY ends up in a post by `phone`, which counts as the person's side, and in the transcript: one line, marked as this agent's words, with nothing that closes the quote
        why = " ".join(re.sub(r"[^\w.,;:!?'/%+-]+", " ", str(b.get("why") or "")).split())[:300]
        try: r = c.transfer(to, f'"{why}"' if why else "", by=me)
        except NotYours: return self.out({"error": "you aren't on this call now"}, 409)
        return self.out({"error": "they went on talking: hear them out first"}, 409) if r is False else self.out({"ok": True, "to": to})


class UnixHTTP(http.client.HTTPConnection):
    """HTTP to the call service over its socket. Used by the phone CLI; the dash has its own copy."""
    def __init__(self, timeout=30): super().__init__("localhost", timeout=timeout)
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM); self.sock.settimeout(self.timeout); self.sock.connect("/run/sandbox/phone.sock" if boxed() else str(SOCK))

# --------------------------------------------------------------------------------------------------- cli


def boxed():
    """This command runs in an agent's sandbox: its own socket is the way in (Door)."""
    try: return study.core_sandbox().boxed_here()
    except (ImportError, AttributeError): return False


def api(method, path, obj=None, timeout=30):
    c = UnixHTTP(timeout)
    try:
        c.request(method, path, body=json.dumps(obj).encode() if obj is not None else None, headers={"Content-Type": "application/json"})
        r = c.getresponse(); b = r.read()
    except (OSError, http.client.HTTPException) as e:
        if boxed(): return {"error": "the phone isn't open to you: from in the sandbox you can use it only on a call that rings for you"}
        return {"error": f"the phone service isn't answering ({e.__class__.__name__}): systemctl --user start hive-phone"}
    finally: c.close()
    try: return json.loads(b)
    except ValueError: return {"error": f"HTTP {r.status}"}


def listen(cid, name):
    """Wait for the person's next words on call CID and print them for the agent, or say the call is over for it."""
    r = api("GET", f"/call/{cid}/listen?name={name}&timeout=90", timeout=120)
    if r.get("error") == "no such call" or r.get("ended"): print("The call ended. Carry on with your work where you left off."); return
    if r.get("error"): print(f"{r['error']}. Carry on with your work."); return
    if r.get("gone"): print(f"You're off the call now ({r.get('agent')} has the line). Carry on with your work where you left off."); return
    if r.get("muted") and not r.get("heard"): print(f"(The person muted their mic; the call is still on. Carry on with your work and post progress; run phone listen {cid} later, or phone talk {cid} \"...\" to say something.)"); return
    if r.get("heard"): print("The person: " + " ".join(r["heard"]) + f'\n\n(Answer with phone talk {cid} "...")'); return
    print(f'(The person said nothing for 90 seconds. Run phone listen {cid} to keep waiting, or phone talk {cid} "..." to say something.)')


SMS_DAILY_CAP = 10


def send_sms(text):
    """Text the person (the first allowed caller in telnyx.json) from the Hive's Telnyx number. Outbound only; replies are not read."""
    import urllib.request, urllib.error
    cfgd = Path.home() / ".config/hive"
    cfg = json.loads((cfgd / "telnyx.json").read_text())
    key = (cfgd / "secrets/telnyx-api-key").read_text().strip()
    text = text.strip()
    if not text: sys.exit("empty text")
    if len(text) > 600: sys.exit("too long for a text (600 characters max); post the rest on the board and send a link")
    count = cfgd / "sms-count.json"
    today = time.strftime("%Y-%m-%d", time.gmtime())
    try: c = json.loads(count.read_text())
    except (OSError, ValueError): c = {}
    if c.get("day") != today: c = {"day": today, "n": 0}
    if c["n"] >= SMS_DAILY_CAP: sys.exit(f"daily text cap ({SMS_DAILY_CAP}) reached; use the board or a ring instead")
    body = json.dumps({"from": cfg["number"], "to": cfg["allowed_callers"][0], "text": text, "type": "SMS"}).encode()
    rq = urllib.request.Request("https://api.telnyx.com/v2/messages", data=body, headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(rq, timeout=30) as r: d = json.load(r)
    except urllib.error.HTTPError as e: sys.exit(f"Telnyx refused the text (HTTP {e.code}): {e.read().decode()[:600]}")
    except OSError as e: sys.exit(f"could not reach Telnyx: {e}")
    c["n"] += 1; count.write_text(json.dumps(c))
    return f"sent (id {d.get('data', {}).get('id')}); {c['n']}/{SMS_DAILY_CAP} today"


def main(argv):
    import argparse
    ap = argparse.ArgumentParser(prog="phone", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    sp.add_parser("serve")
    sp.add_parser("setup")
    t = sp.add_parser("transfer"); t.add_argument("agent"); t.add_argument("--why", default=""); t.add_argument("--call")
    for k in ("answer", "listen"): sp.add_parser(k).add_argument("call")
    for k in ("talk", "hangup"): x = sp.add_parser(k); x.add_argument("call"); x.add_argument("text", nargs="?" if k == "hangup" else None, default="")
    r = sp.add_parser("ring"); r.add_argument("--why", default=""); r.add_argument("--thread"); r.add_argument("--phone", action="store_true", help="also ring the person's own phone")
    sp.add_parser("calls")
    x = sp.add_parser("enroll"); x.add_argument("files", nargs="*")
    sm = sp.add_parser("sms", help="text the person's own number (a link or a short note); capped per day"); sm.add_argument("text")
    s = sp.add_parser("say"); s.add_argument("text"); s.add_argument("-o", default="say.wav"); s.add_argument("--speed", type=float, help="override the saved call speed for this file")
    a = ap.parse_args(argv)
    if a.cmd not in ("answer", "talk", "listen", "hangup", "transfer") and boxed():
        sys.exit(f"phone {a.cmd} doesn't work from in the sandbox: only answer, talk, listen, hangup and transfer do, on a call that rings for you. To reach the person, post on the board.")
    if a.cmd == "serve": return serve()
    if a.cmd == "setup": return setup()
    if a.cmd == "enroll": return enroll(a.files)
    if a.cmd == "say":
        Path(a.o).write_bytes(tts_wav(a.text, speed=a.speed)); print(a.o); return
    if a.cmd == "calls": print(json.dumps(api("GET", "/calls"), indent=1)); return
    me = os.environ.get("HIVE_NAME", "")
    if a.cmd == "answer":
        r = api("POST", f"/call/{a.call}/answer", {"name": me})
        if r.get("result") == "ok":
            so_far = "\n".join(f"  {s}: {t}" for s, t in r.get("lines", []) if s != "system")
            print("You're on the line; the person hears hold music until you speak." + (f" The call so far:\n{so_far}" if so_far else "")
                  + f"\n\n{ON_THE_LINE.format(id=a.call)}" + (f"\n\n{LIMITED_CALL}" if r.get("limited") else "")
                  + f'\n\nNow say hi: phone talk {a.call} "..."')
        elif r.get("error") and r["error"] != "no such call": print(f"You can't pick this call up: {r['error']}. Carry on with your work.")
        elif r.get("result") == "taken" or r.get("result") == "ended" or r.get("error"):
            print(f"Too late: {'the call ended' if r.get('result') == 'ended' or r.get('error') else 'someone else has the line'}. "
                  "Carry on with your work; the transcript gets posted in the thread.")
        return
    if a.cmd in ("talk", "hangup"):
        r = api("POST", f"/call/{a.call}/{'say' if a.cmd == 'talk' else 'hangup'}", {"name": me, "text": a.text}, timeout=120)   # it returns once every sentence is synthesised
        if r.get("error"): print(f"{r['error']}. Carry on with your work."); return
        if a.cmd == "hangup":
            if r.get("hung_up", True): print("Hung up. Carry on with your work where you left off."); return
            if r.get("heard"): print("Not hung up: the person is still talking. They said:\n" + "\n".join(r["heard"]) + f'\n\nAnswer them: phone talk {a.call} "..."'); return
            print("Not hung up: the person is speaking right now. Their words:")
        return listen(a.call, me)
    if a.cmd == "listen": return listen(a.call, me)
    if a.cmd == "transfer":
        cid = a.call or os.environ.get("PHONE_CALL")
        if not cid: sys.exit("phone transfer needs --call ID (or PHONE_CALL set, inside a call)")
        r = api("POST", f"/call/{cid}/transfer", {"to": a.agent, "why": a.why}, timeout=90)   # the last sentence plays out and the post goes up first
        if r.get("error"): sys.exit(f"Not transferred: {r['error']}")
        print("Done: the person is on hold and the agent is picking up. Don't say anything more.")
        return
    if a.cmd == "sms": print(send_sms(a.text)); return
    if a.cmd == "ring":
        name = os.environ.get("HIVE_NAME", "")
        thread = a.thread or os.environ.get("HIVE_THREAD") or thread_of(name)
        res = api("POST", "/ring", {"from": name, "why": a.why, "thread": thread, "phone": a.phone})
        if res.get("error"): sys.exit(res["error"])
        text = (f"Ringing the person: {a.why or 'to talk'}. The ring shows in the dashboard for 10 minutes" + (", and their phone is ringing too (PIN first)" if res.get("phone") else "") + "; answering puts a copy of me on the line.\n"
                f"For you: answer the call in the dashboard if you have a minute.")
        subprocess.run(["hive", "post", "--as-written"] + (["--thread", thread] if thread else []), input=text, text=True)
        print(json.dumps(res))


if __name__ == "__main__":
    main(sys.argv[1:])
