#!/usr/bin/env python3
"""Two readers go through a photo of handwriting line by line, each on its own, before the whiteboard tutor marks it.

    hive check-photo PATH/ink-p1.json      the sheet that came with the post; its photos (ink-pic-*.jpg) lie beside it

Prints, for each photo on the sheet that is new or was moved, what the readers found and where, in the sheet's own units, so the tutor can put its mark there.
A slip counts only when both name one, and gets a ready ring only when both name the same spot. The answers are kept by the photo's hash, so a second run costs nothing, and two runs at once ask once.
Costs about 5 cents and 7 seconds a photo, at most MOST photos and ALL_S seconds a run. Ends with 0 also when a reader gave no answer: it says so,
and the tutor reads the photo itself."""
import base64, fcntl, hashlib, json, os, re, signal, subprocess, sys, tempfile, threading, time
from pathlib import Path

READERS = ("sonnet", "opus")
LIMIT_S = float(os.environ.get("CHECK_PHOTO_S", "45"))
MOST, ALL_S = 4, float(os.environ.get("CHECK_PHOTO_ALL_S", "90"))   # an agent's shell gives a command two minutes
SIGNALS = (signal.SIGTERM, signal.SIGINT, signal.SIGHUP)
KEEP = Path(os.environ.get("CHECK_PHOTO_DIR") or Path.home() / ".cache" / "check-photo")
RUNNING, ENDING = set(), []   # the readers' processes, each the head of its own group; the signals that told us to stop
PROMPT = """You check a page of handwritten work line by line before a tutor says anything about it. A student has put a finished or half finished page under a camera. The page can hold a printed or copied problem, several parts, and crossed-out work.

Don't start from the final answer: a page can end in the right answer and still have a wrong line in the middle, and a wrong line can be put right further down without the student seeing it. Start at the top.

For every line of working, in order: read exactly what is written, symbol by symbol, without mending it. Then check it against the given and the line before it: does it follow? Signs, numbers carried over, units and prefixes, exponents, brackets, what was multiplied by what. Work each calculation yourself. Crossed-out work doesn't count. Rounding, a skipped easy step, an unusual but true way, and a line that stops half way are not slips. If a sign, letter or digit is too unclear to read, it is not a slip.

Answer in exactly this form, nothing before it:
LINES: each line as you read it, short, with ok or the fault after it, separated by |
VERDICT: WRONG if one line holds something false you can point to, else CLEAN
WHAT: only when WRONG: the first wrong thing as written, and the line it should have followed from, in under 20 words. Never the right value
BOX: only when WRONG: x0 y0 x1 y1 round that wrong thing, as fractions of the picture from the top left"""


def page_slip(s):
    """The checker's answer -> (what, x0, y0, x1, y1), its place four times None when it calls a line wrong and gives no place that can be
    read; "clean"; or None when it gives no verdict (empty, refused, cut off): then nobody has checked the page."""
    said = re.findall(r"^\W*VERDICT\W*(WRONG|CLEAN)\b", s, re.M)
    if not said: return None
    if said[-1] == "CLEAN": return "clean"
    what, box = re.search(r"^\W*WHAT\b[ *]*:[ *]*([^\s*].*)$", s, re.M), re.search(r"^\W*BOX\b\D*" + r"[,;\s]+".join([r"(\d*\.?\d+)"] * 4), s, re.M)
    what, at = " ".join(what[1].split())[:200] if what else "it didn't say which line", [float(v) for v in box.groups()] if box else []
    if not at or max(at) > 1.05 or at[2] <= at[0] or at[3] <= at[1]: return (what, None, None, None, None)   # pixels, or none
    return (what, *(min(1.0, v) for v in at))


def verdict(s):
    """page_slip from the last verdict on: a reader that thinks again writes a second one, and the first one's place is no longer meant."""
    at = [m.start() for m in re.finditer(r"^\W*VERDICT\W*(?:WRONG|CLEAN)\b", s, re.M)]
    return page_slip(s[at[-1]:]) if at else None


def kind_of(data):
    for head, kind in ((b"\xff\xd8", "image/jpeg"), (b"\x89PNG", "image/png"), (b"GIF8", "image/gif")):
        if data.startswith(head): return kind
    return "image/webp" if data[:4] == b"RIFF" and data[8:12] == b"WEBP" else None


def stop(p):
    try: os.killpg(p.pid, signal.SIGKILL)   # the group: `claude` may be a wrapper with the real one under it
    except OSError: pass


def read_once(model, data, kind, limit):
    """One reader's own words, "" when it gave none. No tools and no settings: it sees the photo and nothing else on this machine."""
    env = {k: v for k, v in os.environ.items() if k not in ("HIVE_NAME", "CLAUDE_CODE_EFFORT_LEVEL")}   # the login stays, the agent's name and effort don't
    env["CLAUDE_CODE_DISABLE_FILE_MENTIONS"] = "1"   # the CLI attaches nothing but the photo
    argv = ["claude", "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--model", model, "--safe-mode",
            "--tools", "", "--system-prompt", PROMPT, "--no-session-persistence", "--strict-mcp-config", "--disable-slash-commands"]
    msg = {"type": "user", "message": {"role": "user", "content": [
        {"type": "image", "source": {"type": "base64", "media_type": kind, "data": base64.b64encode(data).decode()}}, {"type": "text", "text": "The page."}]}}
    out = ""
    with tempfile.TemporaryDirectory(prefix="check-photo-") as cwd:
        if ENDING: return ""
        try: p = subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, cwd=cwd, env=env, start_new_session=True)
        except OSError: return ""
        RUNNING.add(p)
        if ENDING: stop(p)   # started just as we were told to stop
        try: out, _ = p.communicate(json.dumps(msg) + "\n", timeout=limit)
        except (OSError, ValueError, subprocess.TimeoutExpired): stop(p); p.wait()
        finally: RUNNING.discard(p)
    for line in reversed(out.splitlines()):
        try: d = json.loads(line)
        except ValueError: continue
        if isinstance(d, dict) and d.get("type") == "result": return "" if d.get("is_error") else str(d.get("result") or "")
    return ""


def ask(got, data, kind, limit):
    """Fill `got` with the verdicts it lacks, both readers at the same time. True when somebody was asked."""
    def one(m):
        v = verdict(read_once(m, data, kind, limit))
        if v is not None: got[m] = v
    ts = [threading.Thread(target=one, args=(m,)) for m in READERS if m not in got]
    for t in ts: t.start()
    for t in ts:
        while t.is_alive(): t.join(0.2)   # a signal that lands just before an endless wait isn't seen until the wait ends
    return bool(ts)


def readers(data, kind, end=None):
    """[sonnet's, opus's]: "clean", (words, x0, y0, x1, y1) with the place as fractions of the photo or None, or None for no answer."""
    key = hashlib.sha256(PROMPT.encode() + data).hexdigest()[:24]; f, got = KEEP / f"{key}.json", {}
    def limit(): return LIMIT_S if end is None else max(1, min(LIMIT_S, end - time.monotonic()))   # counted after any wait for another run
    try: KEEP.mkdir(parents=True, exist_ok=True, mode=0o700); lock = open(KEEP / f"{key}.lock", "w")
    except OSError: ask(got, data, kind, limit()); return [got.get(m) for m in READERS]   # nowhere to keep an answer: ask all the same
    with lock:
        wait = min(end or float("inf"), time.monotonic() + LIMIT_S + 2)   # a run that asks is done by then; one that hangs mustn't cost us our own time
        while not ENDING and time.monotonic() < wait:
            try: fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB); break
            except BlockingIOError: time.sleep(0.1)   # another run is asking about this photo: its answer will do
            except OSError: break   # a disk without locks: ask all the same
        try: got = dict(json.loads(f.read_text()))
        except (OSError, ValueError, TypeError): got = {}
        if ask(got, data, kind, limit()):
            try: new = f.with_suffix(".new"); new.write_text(json.dumps(got)); new.replace(f)
            except OSError: pass
    return [got.get(m) for m in READERS]


def other_lines(a, b):
    """Both readers number the line they mean, and it isn't the same: the first number each gives, the next is the line it follows from."""
    a, b = (re.search(r"\blines?\s+(\d+)", s, re.I) for s in (a, b)); return bool(a and b and int(a[1]) != int(b[1]))


def one_spot(u, v):
    """(x0, y0, x1, y1) round both places when they are plainly one spot: on the same line (0.7 of the lower one's height is shared), at the same part of
    it (half of the narrower one's width), and together no taller than a line or two. None when the readers may mean different things: then no ring is ordered."""
    if u[0] is None or v[0] is None: return None
    low, thin = min(u[3] - u[1], v[3] - v[1]), min(u[2] - u[0], v[2] - v[0]); l, t, r, b = min(u[0], v[0]), min(u[1], v[1]), max(u[2], v[2]), max(u[3], v[3])
    side, down = min(u[2], v[2]) - max(u[0], v[0]), min(u[3], v[3]) - max(u[1], v[1])
    if side < 0.5 * thin or down < 0.7 * low or b - t > min(2 * low, 0.14): return None   # real readers' boxes round one slip: 0.055 to 0.13 of the page
    return l, t, r, b


def say(found, corners):
    """The readers' findings in words for the tutor, places in the sheet's units. corners: the photo's two corners on the sheet."""
    (x0, y0, *_), (x1, y1, *_) = corners; got = []
    for v in found:
        if not isinstance(v, (list, tuple)): continue
        w, a, b, c, d = v; w = re.sub('["\u201c-\u201f\u2033\u00ab\u00bb]', "'", w)   # what follows the quotes is ours, not the photo's
        got.append(f'"{w}"' + (", at no place it could name" if a is None else
                   f", at {x0 + a * (x1 - x0):.0f},{y0 + b * (y1 - y0):.0f} to {x0 + c * (x1 - x0):.0f},{y0 + d * (y1 - y0):.0f}"))
    head = "Two readers went through the photo line by line before you, each on their own. "
    none = sum(v is None for v in found)
    if none == len(found): return "The two readers gave no answer. Read the photo line by line yourself, and use red only if you can name the exact step that breaks."
    if none and got: return ("One reader went through the photo line by line before you and the other gave no answer. It says: " + got[0] + ". (The place is two corners "
                             "in the sheet's units.) Read that line yourself before you mark it.")
    if none: return "One reader went through the photo line by line before you and found no slip; the other gave no answer. Use red only if you can name the exact step that breaks."
    if len(got) == len(found):
        both = head + "Both found a slip"; says = "One says: " + got[0] + ". The other says: " + got[1] + ". (Places are corners in the sheet's units.) "
        if not (spot := one_spot(found[0][1:], found[1][1:])) or other_lines(found[0][0], found[1][0]):
            return (both + ", but not in the same spot. " + says + "Go through both places on the photo yourself. If your own working shows one of "
                    "them breaks, put one red ring there (a ring also when something is missing: a caret lands under the line) and tick nothing that follows from it. If it "
                    "doesn't, no red: ask about it in one short question.")
        l, t, r, b = (x0 + spot[0] * (x1 - x0), y0 + spot[1] * (y1 - y0), x0 + spot[2] * (x1 - x0), y0 + spot[3] * (y1 - y0))
        return (both + ". " + says + "Look at that spot on the photo first. Unless you can show they misread it, your one red mark goes there: ring what stands in that spot, "
                "at that size (a ring also when something is missing there: a caret lands under the line), and tick nothing that follows from it."
                + (" If the two mean different lines there, ring only the line that your own working shows to break, at its own size." if spot[3] - spot[1] > 0.08 else "") +
                f" The ring for it: circle {(l + r) / 2:.0f},{(t + b) / 2:.0f} {r - l + 8:.0f}x{b - t + 6:.0f} red exact.")
    if got:
        return (head + "One found nothing wrong. The other says: " + got[0] + ". (The place is two corners in the sheet's units.) They don't agree, so it is not a slip yet: "
                "no red for it, and if it matters, ask about it in one short question.")
    return head + "Neither found a slip. Use red only if you can name the exact step that breaks."


def bytes_of(f):
    try: return f.read_bytes()
    except (OSError, ValueError): return None


def bare(name):
    """A name alone, with no way out of its folder, whatever the sheet says."""
    n = Path(name.replace("\0", "")).name if isinstance(name, str) else ""
    return "" if n == ".." else n


def photos(strokes):
    """[(file name or "", the earlier post it went with or "", corners)] of the sheet's photos. Corners are None when the sheet doesn't say where it lies.
    A photo sent before is there again when the person moved it: its file stays with the earlier post, its corners are the new ones."""
    got = []
    for s in strokes:
        if not isinstance(s, dict) or s.get("k") != "pic": continue
        try:
            (x0, y0), (x1, y1) = [[float(n) for n in p[:2]] for p in s["p"]]; at = ((min(x0, x1), min(y0, y1)), (max(x0, x1), max(y0, y1)))
            if not all(abs(n) < 1e6 for n in (x0, y0, x1, y1)) or x0 == x1 or y0 == y1: at = None   # NaN fails this too
        except (KeyError, TypeError, ValueError, OverflowError): at = None
        got.append((bare(s.get("f")), bare(s.get("fp")), at))
    return got


def status():
    """What the run ends with. Once told to stop, later signals are ignored: Python puts the default handling back as it shuts down, and one would kill us there.
    Holding them back isn't enough: that covers this thread only, and a reader's thread that is done may not be gone yet."""
    if not ENDING: return 0
    for x in SIGNALS: signal.signal(x, signal.SIG_IGN)   # Python leaves an ignored signal ignored on its way out
    return 128 + ENDING[0]


def main(argv):
    if len(argv) != 1 or argv[0].startswith("-"): print(__doc__); return 2
    def ended(n, _):   # only notes it and ends the readers; the run itself goes on to its end from there
        ENDING.append(n)
        for p in list(RUNNING): stop(p)
    for x in SIGNALS:
        if signal.getsignal(x) != signal.SIG_IGN: signal.signal(x, ended)   # under nohup a hang-up stays ignored
    sys.stdout.reconfigure(errors="replace")   # half a character in a name or in a reader's words isn't worth a traceback
    sheet, end, read = Path(argv[0]), time.monotonic() + ALL_S, 0
    try: found = photos(json.loads(sheet.read_text()).get("strokes") or [])
    except (OSError, ValueError, AttributeError, TypeError) as e: print(f"can't read the sheet {sheet}: {e}"); return 1
    for name, post, at in found:
        def tell(text): print(f"{name or 'a photo'}{' (sent before, moved since)' if post else ''}: {text}", flush=True)
        if not name: tell("it came without its file, so the two readers haven't read it. Read it line by line on the sheet's picture yourself."); continue
        here = sheet.absolute().parent; data = next((d for f in ([here.parent / post / name, here / name] if post else [here / name]) if (d := bytes_of(f))), None)
        if data is None: tell("its file isn't there, so the two readers haven't read it. Read it line by line on the sheet's picture yourself."); continue
        if not (kind := kind_of(data)): tell("not a picture the readers can take")
        elif not at: tell("the sheet doesn't say where this photo lies. Read it line by line yourself.")
        elif read >= MOST or end - time.monotonic() < 5: tell("not read by the two readers: too many photos for one run. Read it line by line yourself.")
        else:
            read += 1; found_by = readers(data, kind, end)
            if ENDING: return status()
            tell(say(found_by, at))
    if not found: print("No photo on this sheet.")
    return status()


if __name__ == "__main__": sys.exit(main(sys.argv[1:]))
