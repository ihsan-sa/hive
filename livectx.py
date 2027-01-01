#!/usr/bin/env python3
"""Live context: what the hive already knows on the subject of a person's new message, for the first prompt of the agent it wakes.
A fresh agent has none of the hive's working memory: asked "what is the strategy here" over a screenshot of an offer, it answered from
one old note and missed the live picture (another offer, a decision taken that week, two replies in), all of it on a focus card and in
that focus's newest threads (12111223d404). The words of the message, its attachments' names, the text of its images (tesseract) and
small text files are matched against each focus's name, aim, card and recent thread titles; the thread's own focus always counts.
For up to 2 foci it prints the card and the newest threads in it, with the person's latest words in each. Below that, every chat the
person wrote in lately, one title a row: the agent sees by meaning which one is on its subject, where shared words missed it (12231156241b).

  livectx.py --post ID [--for NAME] [--agents] [--files] [--asks] [--at EPOCH] [--debug]   the block for the start prompt, or nothing
--agents takes a brief by another agent too: the chat's own focus and those of the chats the brief names, never its words (pick_named).
--files adds the files the person already sent in those chats, so nobody asks for one twice.
--asks puts one more part on top when the post is about to change a page they have asked about before: the `hive asks about NAME` to run first (askhint.py).
--at replays a past start: focus records and posts after it don't exist yet, and nothing is logged.
Stdlib only (tesseract and pdftotext are used when present). The starter runs it on a fresh start with a time limit, and a failure
here only means no block."""
import argparse, collections, concurrent.futures, datetime as dt, json, math, os, re, shutil, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import askhint, asks, inksaid, kb, focus, memory, zone
from inksaid import said_words

CAP_FILES, FILE_DAYS = 6, 21   # the person's own files named in the block: the newest, as far back as a word profile looks
AGENT = re.compile(r"[a-z][0-9a-f]{4}")   # an agent's own name; a timer's or a script's post ("status-timer", "postland") is a fixed brief, not a subject
CAP_CHATS, CHAT_DAYS, TITLE_MAX = 120, 21, 60   # the list of the person's recent chats: about 1,800 tokens; at 60 rows a chat from two weeks back that had the answer was off it
ABOUT_ROWS, ABOUT_WORDS, ABOUT_MIN = 40, 8, 0.7   # what a chat is about, beside its title: the newest rows, words each, the least a word must weigh
MATCH_FILES, MATCH_S, RARE_DF, NAME_DF, MATCH_TEXT = 3, 2.0, 4, 8, 200000   # a sent file that shares a rare word with the question (matching_files)
CAP_FOCI, CAP_THREADS, CARD_MAX, TOTAL_MAX, SAID_MAX = 2, 4, 1200, 5000, 160
TAIL = 40 << 20             # the board's last 40 MB: about four weeks, the threads a card's "newest" can mean
PROFILE_DAYS = 21           # a focus's thread titles count in its word profile while the thread moved in the last 3 weeks
QUERY_WORDS, DOC_WORDS = 120, 600
MAX_DF = 2                  # a word in more foci's profiles than this picks none out ("send", "design", "meeting")
MIN_SHARED, MIN_SCORE, SECOND = 2, 8.0, 0.6   # calibrated by hand on 69 openers of the person (Dec 1 to 11): 16 fired, 3 of them off the subject
OCR_MAX, OCR_S, FILES_S, TEXT_MAX = 2, 3, 3.5, 8000   # FILES_S: all OCR and pdftotext together, so the start isn't held up
IMAGES = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".tif", ".tiff"}
TEXTS = {".txt", ".md", ".csv", ".eml", ".json", ".html", ".htm"}
FILES = os.path.realpath(os.path.join(kb.H, "files"))
RENAMED, LOG = os.path.join(kb.H, ".hive", "renamed.jsonl"), os.path.join(kb.H, ".hive", "livectx.jsonl")
NOT_AGENTS = {"person", "hives", "box", "starter", "watchdog", "progress", "asks", "keeper-timer", "postland", "leftover-router", "file-check"}

def stamp(s):
    if isinstance(s, (int, float)): return float(s)
    try: return dt.datetime.fromisoformat(str(s)).timestamp()
    except ValueError: return 0.0

def thread_of(p): return str(p.get("thread") or p.get("id"))

def jsonl(path, need=None):
    """The records of a jsonl file; with need, only lines holding that string are parsed."""
    out = []
    try:
        with open(path, errors="replace") as f:
            for l in f:
                if need and need not in l: continue
                try: r = json.loads(l)
                except ValueError: continue
                if isinstance(r, dict): out.append(r)
    except OSError: pass
    return out

def end_of(f, size, t):
    """About where the posts after t begin: the board is appended in time order. A step of slack, for posts a little out of order."""
    lo, hi = 0, size
    while hi - lo > 1 << 20:
        mid = (lo + hi) // 2; f.seek(mid); f.readline()
        try: late = stamp(json.loads(f.readline())["at"]) > t
        except (ValueError, KeyError, TypeError): late = True
        lo, hi = (lo, mid) if late else (mid, hi)
    return min(size, hi + (1 << 20))

def board_tail(t):
    """Board posts of the TAIL bytes up to time t, in board order: a replay (--at) gets the window that start had, however much was posted since."""
    try:
        with open(focus.BOARD, "rb") as f:
            end = end_of(f, f.seek(0, 2), t); start = max(0, end - TAIL)
            f.seek(start); lines = f.read(end - start).decode("utf-8", "replace").splitlines()[1:]
    except OSError: return []
    out = []
    for l in lines:
        try: p = json.loads(l)
        except ValueError: continue
        if isinstance(p, dict) and p.get("id") and stamp(p.get("at")) <= t: out.append(p)
    return out

def words(text, cap):
    keep, kb.RECALL_WORDS = kb.RECALL_WORDS, cap
    try: return list(kb.recall_words(text))
    finally: kb.RECALL_WORDS = keep

def own_file(path):
    """An attachment's real path when it lies in ~/files, else None: a post can name any path."""
    try: r = os.path.realpath(str(path))
    except (OSError, ValueError): return None
    return r if r.startswith(FILES + os.sep) and os.path.isfile(r) else None

def file_text(posts):
    """The names of the posts' attachments, the text tesseract reads in up to OCR_MAX images, and the start of small text files and PDFs."""
    out, ocr, end = [], 0, time.time() + FILES_S
    for p in posts:
        for x in p.get("files") or []:
            if not isinstance(x, dict): continue
            name = str(x.get("name") or ""); out.append(re.sub(r"[_.-]+", " ", name))
            path = own_file(x.get("path") or "")
            if not path: continue
            ext = os.path.splitext(path)[1].lower()
            left = min(OCR_S, end - time.time())
            try:
                if ext in IMAGES and ocr < OCR_MAX and left > 0.3 and shutil.which("tesseract") and os.path.getsize(path) < 12 << 20:
                    ocr += 1
                    r = subprocess.run(["tesseract", path, "-", "--psm", "3"], capture_output=True, text=True, timeout=left)
                    out.append(r.stdout[:TEXT_MAX])
                elif ext in TEXTS and os.path.getsize(path) < 4 << 20:
                    with open(path, errors="replace") as f: out.append(f.read(TEXT_MAX))
                elif ext == ".pdf" and ocr < OCR_MAX and left > 0.3 and shutil.which("pdftotext"):
                    ocr += 1
                    r = subprocess.run(["pdftotext", "-l", "2", path, "-"], capture_output=True, text=True, timeout=left)
                    out.append(r.stdout[:TEXT_MAX])
            except (OSError, subprocess.SubprocessError, ValueError): pass
    return "\n".join(out)

def titles(threads, posts, t):
    """thread -> its name as people read it (judge.title_of): its newest rename up to t, else its first post's first line."""
    out = {}
    for r in jsonl(RENAMED):
        if r.get("thread") in threads and stamp(r.get("at")) <= t and str(r.get("title") or "").strip(): out[r["thread"]] = str(r["title"]).strip()
    for p in posts:
        th = thread_of(p)
        if th in threads and th not in out:
            if not focus.HASH.fullmatch(th) and not re.fullmatch(r"[0-9a-f]{12}", th): out[th] = th; continue
            if memory.outside(p): out[th] = th; continue   # a door's or limited user's words don't go into a prompt as a title
            line = next((l.strip() for l in str(p.get("text") or "").splitlines() if l.strip()), "")
            out[th] = re.sub(r"^\(from [^)]*\)\s*", "", re.sub(r"^(?:@[\w-]+[\s,:]*)+", "", line))[:120] or th
    return out

def status_lines(threads, t):
    """thread -> the first line of its newest status bar up to t."""
    out = {}
    try:
        with open(focus.STATUS, errors="replace") as f:
            for l in f:
                if not any(th in l for th in threads): continue
                try: r = json.loads(l)
                except ValueError: continue
                if isinstance(r, dict) and r.get("thread") in threads and stamp(r.get("at")) <= t:
                    out[r["thread"]] = next((x.strip() for x in str(r.get("text") or "").split("\n") if x.strip()), "")
    except OSError: pass
    return out

def brief(p):
    """A post one of this hive's own agents wrote: what an agent the person didn't wake starts from. Not a door's, another Hive's or a timer's."""
    return bool(AGENT.fullmatch(str(p.get("from", "")).lower())) and not memory.outside(p)

# A brief that asks for a judgement from scratch gets no block: the card carries the builder's own account of the work. It errs to silence.
JUDGE = re.compile(r"\b(?:review(?:er|ing)?|judg(?:e|ing)|grad(?:e|er|ing)|audit(?:or)?|evaluat(?:e|or|ing)|verify|blind|independent(?:ly)?|second opinion|non-builder|if it's sound|drill|test round|red[- ]team|"
                   r"(?:did ?n[o']t|did not|have ?n[o']t|have not|never) (?:build|built|write|written|wrote|make|made|see|seen|work(?:ed)? on))\b", re.I)
def judging(p): return bool(JUDGE.search(str(p.get("text") or "")[:300].replace("\u2019", "'")))

def named_chats(posts, mine):
    """The chats the opening posts name (by thread or post id) or were started from, in that order, without their own."""
    by_id = {thread_of(p): thread_of(p) for p in posts} | {p["id"]: thread_of(p) for p in posts}   # a named thread ("feedback") by its name
    ids = [str(p["parent"]) for p in mine if p.get("parent")] + [x for p in mine for x in re.findall(r"\b[0-9a-f]{12}\b", str(p.get("text") or ""))]
    return [x for x in dict.fromkeys(by_id[i] for i in ids if i in by_id) if x != thread_of(mine[0])]

def pick_named(st, recs, posts, mine):
    """pick() for an agent's brief: the chat's own focus, then those of the chats the brief names. Not by words: a brief is long, and in a
    replay of 60 (Dec 20 to 23) its common words matched a wrong focus 13 times of 18, where the chat's own focus was right each time."""
    own, briefed, walled = walls(st, recs, posts, thread_of(mine[0]))
    of, byid = focus.focus_finder(st, posts), {f["id"]: f for f in st["foci"] if f["id"] != focus.MISC}
    out = [(byid[own], "this chat is filed under it", [], None)] if own in byid else []
    for x in named_chats(posts, mine):
        f = byid.get(of(x))
        if f and not walled(x) and f["id"] not in briefed and all(f is not h[0] for h in out): out.append((f, f"the brief names chat {x}, filed under it", [], None))
    return out[:CAP_FOCI]

def drawing(mine):
    """Is the message the person's drawing? Then the picture holds the question. The note that comes with it says to answer without reading
    first, and the look-up said to open old chats first: 3 of 4 new agents that got both read first (a4ce3, 15 timed sends, 2026-12-31)."""
    pics = lambda p: [f for f in p.get("files") or [] if isinstance(f, dict) and inksaid.INK_PIC.fullmatch(os.path.basename(str(f.get("path") or "")))]
    return bool(mine) and all(memory.from_person(p) and not p.get("relay_of") and pics(p) for p in mine)

def sent_files(posts, mine, shown, walled, t):
    """Lines for the files the person already sent in this chat, in the chats its opening posts name or came from, and in the threads
    shown: path, when, where and their words with it. An agent that isn't told asks for a file they sent yesterday (k4428)."""
    th = thread_of(mine[0]); near = {th, *named_chats(posts, mine)}
    mine_ids, near_rows, rows = {p["id"] for p in mine}, [], []
    for p in reversed(posts):
        x = thread_of(p)
        if x not in near and x not in shown or p["id"] in mine_ids or (x != th and walled(x)): continue
        if stamp(p.get("at")) < t - FILE_DAYS * 86400 or not memory.from_person(p): continue
        paths = [r for f in p.get("files") or [] if isinstance(f, dict) and (r := own_file(f.get("path") or ""))]
        if not paths: continue
        s = " ".join(said_words(p).split())
        said = f': "{s[:80]}{"..." if len(s) > 80 else ""}"' if s and s != "A file." else ""
        more = f" and {len(paths) - 1} more beside it" if len(paths) > 1 else ""
        (near_rows if x in near else rows).append(f"- ~/{os.path.relpath(paths[0], os.path.realpath(kb.H))}{more}, {local(stamp(p.get('at')))}, chat {x}{said}")
    got = (near_rows + rows)[:CAP_FILES]
    return ["\nFiles the person already sent in these chats (when the question is about one, open the file itself before you answer, and never ask for it again):"] + got if got else []

def by_thread(posts, t):
    """thread -> everything written in it in the last CHAT_DAYS, lower case: what tells a rare word from a common one."""
    out = {}
    for p in posts:
        if stamp(p.get("at")) >= t - CHAT_DAYS * 86400: out.setdefault(thread_of(p), []).append(str(p.get("text") or ""))
    return {x: "\n".join(v).lower() for x, v in out.items()}

def whole_text(path):
    """A sent file's own text, or "" when it has none that can be read in time."""
    ext = os.path.splitext(path)[1].lower()
    try:
        if ext == ".pdf" and shutil.which("pdftotext"): return subprocess.run(["pdftotext", path, "-"], capture_output=True, text=True, errors="replace", timeout=MATCH_S).stdout[:MATCH_TEXT]
        if ext in TEXTS and os.path.getsize(path) < 4 << 20:
            with open(path, errors="replace") as f: return f.read(MATCH_TEXT)
    except (OSError, subprocess.SubprocessError, ValueError): pass
    return ""

def matching_files(posts, mine, walled, t, texts):
    """Lines for up to MATCH_FILES files the person sent in any chat that share a rare word with the message: one that at most RARE_DF chats
    hold and the file has three times, or at most NAME_DF chats hold and the file's name has. An agent asked why CppSim refused a delay had the
    error log's name in its list of chats, never opened it, and said nothing on record had the answer (12231209aeaf). The path and the word
    are shown, never the file's text. Plain word matching ranked one long workbook first for every question."""
    th, sent = thread_of(mine[0]), {}
    for p in posts:
        x = thread_of(p)
        if x == th or stamp(p.get("at")) < t - FILE_DAYS * 86400 or not memory.from_person(p) or not p.get("files") or walled(x): continue
        for f in p["files"]:
            r = own_file(f.get("path") or "") if isinstance(f, dict) else None
            if r and os.path.splitext(r)[1].lower() not in IMAGES: sent[r] = (stamp(p.get("at")), x)
    if not sent: return []
    ask, rare, full = words("\n".join(said_words(p) for p in mine), 200), {}, {}
    for word in ask:
        w = word[:-1] if word.endswith("s") and len(word) > 4 else word
        full[w] = word
        if len(w) > 3: rare[w] = sum(w in s for x, s in texts.items() if x != th)
    rare = {w: n for w, n in rare.items() if n <= NAME_DF}
    if not rare: return []
    ex = concurrent.futures.ThreadPoolExecutor(4); jobs = {ex.submit(whole_text, r): r for r in sent}
    done, _ = concurrent.futures.wait(jobs, timeout=MATCH_S); ex.shutdown(wait=False, cancel_futures=True)
    text = {jobs[j]: j.result().lower() for j in done}
    rows, seen = [], set()
    for r, (at, x) in sent.items():
        name, hits = re.sub(r"[\W_]+", " ", os.path.basename(r)).lower(), []
        for w, n in rare.items():
            rx = re.compile(r"\b" + re.escape(w)); c = len(rx.findall(text.get(r, "")))
            if rx.search(name) or (n <= RARE_DF and c >= 3): hits.append((math.log(len(texts) / max(1, n)) * (1.5 if rx.search(name) else 1), w, c))
        if hits: rows.append((sum(h[0] for h in hits), at, r, x, sorted(hits, reverse=True)))
    out = []
    for _, at, r, x, hits in sorted(rows, reverse=True):
        if os.path.basename(r) in seen: continue   # the same file sent twice
        seen.add(os.path.basename(r))
        out.append(f"- ~/{os.path.relpath(r, os.path.realpath(kb.H))}, {local(at)}, chat {x}: " + ", ".join(f'"{full[w]}"' + (f" {c} times" if c > 1 else "") for _, w, c in hits[:3]))
        if len(out) == MATCH_FILES: break
    tell = "Open one only if the drawing, or the words with it, ask for something the picture doesn't hold:" if drawing(mine) else "Open each one that could hold the answer before you answer, search, or say it isn't on record:"
    return ["\nFiles the person sent in other chats that share a rare word with this message. " + tell] + out if out else []

def about(posts, names, texts, t):
    """thread -> a few words the person used there that its title lacks, the most telling first: a chat called "We have a lot of usage to use up"
    was where renting a server got decided, and an agent asked about that passed it by (12231209aeaf). A word counts when an agent used it
    there too (a typo or an aside isn't the subject), more when the person repeats it, less the more chats hold it."""
    said, back = {}, {}
    for p in posts:
        x = thread_of(p)
        if x not in names or stamp(p.get("at")) < t - CHAT_DAYS * 86400: continue
        if memory.from_person(p): said.setdefault(x, collections.Counter()).update(set(words(said_words(p), 400)))
        elif not memory.outside(p): back.setdefault(x, set()).update(re.findall(r"[a-z]{4,}", str(p.get("text") or "").lower()))
    df = collections.Counter(w for s in texts.values() for w in set(re.findall(r"[a-z]{4,}", s)))
    base = lambda w: w[:-1] if len(w) > 4 and w.endswith("s") and not w.endswith("ss") else w
    out = {}
    for x, ws in said.items():
        best, title = {}, names[x].lower()
        for w, m in ws.items():
            if not re.fullmatch(r"[a-z]{4,}", w) or w not in back.get(x, ()) or base(w) in title: continue
            best[base(w)] = max(best.get(base(w), (0, "")), ((1 + math.log(m)) * math.log(len(texts) / max(1, df[w])), w))
        out[x] = [w for v, w in sorted(best.values(), reverse=True)[:ABOUT_WORDS] if v > ABOUT_MIN]
    return out

CHATS_HEAD = "## The person's own recent chats, newest first"
CHATS_TELL = ("Look down the titles before you answer, and the words after \"about\", which the person used in that chat: a title is only how it began. If one is on your subject, open it first with `hive read --thread ID`: it may already hold the answer, "
              "a decision or the file you need. If they already chose or decided something there, lead with that. Read its newest posts first: "
              "where an older note, card or post says otherwise, the newest one holds. A file named in a row is at `~/files/*/NAME`: when it could hold the answer, open it before you search the web or say something can't be found.")
CHATS_INK = ("The message is a drawing: answer it from its picture first. Open one of these with `hive read --thread ID` only if the drawing, or the words with it, ask about something from another chat; "
             "its newest posts count over its older ones.")
EARLY = os.path.join(kb.H, ".hive", "livectx-chats.json"); EARLY_S = 6 * 3600; END_EARLY = "\x1e"
PLAIN_NAME = re.compile(r"[\W_\d]*(image|img|photo|picture|screenshot|screen shot|pasted|clipboard|file|recording|untitled.document|ink-.*)?[\W_\d]*(at [\d. apm\u202f]+)?|[0-9a-f-]{16,}", re.I)

NAMED_DOCS, DOCS = 6, {".pdf", ".docx", ".doc", ".pptx", ".xlsx", ".csv", ".md", ".txt", ".zip"}
def telling(paths):
    """The file names among these that say something ("offer.pdf", not "image.png" or "IMG_2322.png"), each once: every document up to
    NAMED_DOCS, the newest kept, and other files only up to two names in all. Two names a row hid the PDF that held an answer (12231209aeaf)."""
    got, docs = [], []
    for p in paths:
        b = " ".join(os.path.basename(p).split())
        if not PLAIN_NAME.fullmatch(os.path.splitext(b)[0]) and b[:40] not in got:
            got.append(b[:40])
            if os.path.splitext(b)[1].lower() in DOCS: docs.append(b[:40])
    docs = docs[-NAMED_DOCS:]
    rest = [g for g in got if g not in docs][-(2 - len(docs)):] if len(docs) < 2 else []
    return [g for g in got if g in docs or g in rest]

def recent_chats(posts, mine, walled, t, texts=None):
    """One row for each chat the person wrote in lately, the last moved first: its title, when, the files they sent in it, and for the newest
    what it is about in their own words.
    A list, not a match: in a replay of 60 openers of the person (Dec 8 to 23) matching words against the chats' own text named a wrong chat
    more often than a right one, while the title of the right one was plain to read."""
    th, at, files = thread_of(mine[0]), {}, {}
    for p in posts:
        x = thread_of(p)
        if x == th or stamp(p.get("at")) < t - CHAT_DAYS * 86400 or not memory.from_person(p): continue
        at[x] = stamp(p.get("at")); files.setdefault(x, []).extend(f["path"] for f in p.get("files") or [] if isinstance(f, dict) and own_file(f.get("path") or ""))
    names, rows = titles(set(at), posts, t), []
    new = [x for x in sorted(at, key=lambda x: -at[x]) if not walled(x)][:ABOUT_ROWS]
    on = about(posts, {x: str(names.get(x, x))[:TITLE_MAX] for x in new}, texts or by_thread(posts, t), t)
    for x in sorted(at, key=lambda x: -at[x]):
        name = " ".join(str(names.get(x, x)).split())
        if name == x and re.fullmatch(r"[0-9a-f]{12}", x) or walled(x): continue   # an outside opener has no title to show
        n = len(files[x]); told = telling(files[x])
        rows.append(f"- {x} {name[:TITLE_MAX]} ({ago(t - at[x])} ago{f', {n} file' + 's' * (n > 1) if n else ''}{': ' + ', '.join(told) if told else ''})" + (" about: " + ", ".join(on[x]) if on.get(x) else ""))
        if len(rows) == CAP_CHATS: break
    if not rows: return []
    return ["\n" + CHATS_HEAD,
            CHATS_INK if drawing(mine) else CHATS_TELL] + rows

def card(f):
    """A focus's card as one text: In short, the arc, then the summary (Now, Lately, Needs you)."""
    parts = []
    if (f.get("lead") or {}).get("text"): parts.append("In short: " + f["lead"]["text"].strip())
    if (f.get("arc") or {}).get("text"): parts.append("Arc: " + f["arc"]["text"].strip())
    if (f.get("summary") or {}).get("text"): parts.append(f["summary"]["text"].strip())
    return "\n".join(parts)

def card_at(f):
    return max([(f.get(k) or {}).get("at") or 0 for k in ("lead", "arc", "summary")])

def ago(s):
    s = max(0, int(s))
    return f"{s // 60} min" if s < 3600 else f"{s // 3600} h" if s < 2 * 86400 else f"{s // 86400} days"

def local(at): return f"{dt.datetime.fromtimestamp(at, zone.tz()):%b %-d %H:%M} {zone.label()}"   # the person's clock, named

NAME_START = re.compile(r"(?:^|[.!?:;]\s+|\n\s*[-*#>\d.)\s]*|[(\"'\u201c]\s*)$")
CODE = re.compile(r"[a-z]{2,}\d{2,}[a-z]?")   # a course code or part number ("ece207", "tps63020") is a name however it is written
def names_in(text):
    """The words a text writes only capitalized, and at least once inside a sentence, and codes like "ece207": the names of people, companies and things
    ("Lena", "ACME", "KiCad"), which pick out a subject where common words ("meeting", "design") don't."""
    cap, low = set(), set()
    for m in re.finditer(r"[A-Za-z][A-Za-z0-9_]{2,}", text):
        w = m.group(); k = w.lower()
        if w[0].islower(): low.add(k)
        elif not NAME_START.search(text[max(0, m.start() - 12):m.start()]): cap.add(k)
    return (cap - low) | {w for w in cap | low if CODE.fullmatch(w)}

def filed(st, recs, x, first):
    """The focus id chat x is filed under, by the starter's rule (focus.group_for, without its brief test): its tag; only a chat never
    tagged falls back on the group the person picked at its start, then its parent's focus. A chat taken out of a focus is in none (E37b)."""
    fid = focus.focus_of(st, x)
    if fid or focus.tag_history(recs, x) or not first: return fid
    return focus.picked_group(first) or (first.get("parent") and focus.focus_of(st, first["parent"])) or None

def walls(st, recs, posts, th):
    """(the chat's own focus id, thread -> True when it may not be shown): a thread in a group (a focus with the person's own instructions
    or files) that this chat isn't in is walled (E37: a chat outside a group neither follows its instructions nor quotes its files)."""
    firsts = {}
    for p in posts: firsts.setdefault(thread_of(p), p)
    if {f["id"] for f in st["foci"] if f.get("brief")}:   # a thread older than the tail: its real opener (its picked group), from the whole board
        firsts |= focus.openers([x for x, p in firsts.items() if p.get("id") != x] + ([th] if th not in firsts else []))
    own = filed(st, recs, th, firsts.get(th))
    briefed = {f["id"] for f in st["foci"] if f.get("brief")} - {own}
    memo = {}
    def walled(x):
        if x not in memo: memo[x] = bool(briefed) and filed(st, recs, x, firsts.get(x)) in briefed
        return memo[x]
    return own, briefed, walled

def pick(st, recs, posts, mine, qtext, t, debug=False):
    """[(focus, why, shared words, score)]: the chat's own focus first, then foci whose profile shares uncommon words with the message."""
    if isinstance(qtext, str): qtext = [qtext]
    th = thread_of(mine[0])
    of = focus.focus_finder(st, posts)
    foci = [f for f in st["foci"] if f["id"] != focus.MISC]
    own, briefed, walled = walls(st, recs, posts, th)
    out = [(f, "this chat is filed under it", [], None) for f in foci if f["id"] == own]
    # the word profile: name, aim, card and the titles of its threads that moved lately
    recent = {}
    for p in posts:
        if stamp(p.get("at")) >= t - PROFILE_DAYS * 86400: recent[thread_of(p)] = stamp(p.get("at"))
    fid_of = {x: of(x) for x in recent if not walled(x)}
    names = titles({x for x, fid in fid_of.items() if fid}, posts, t)
    prof, texts = {}, []
    for f in foci:
        ths = [x for x, fid in fid_of.items() if fid == f["id"] and x != th]
        text = "\n".join([f["name"], f["id"].replace("-", " "), f.get("aim") or "", card(f)] + [names.get(x, "") for x in ths])
        prof[f["id"]] = set(words(text, DOC_WORDS)); texts.append(text)
    n = len(prof) or 1
    named = names_in("\n\n".join(texts))   # over every card, so a word one card capitalizes ("Actions") and others don't isn't a name
    df = {}
    for ws in prof.values():
        for w in ws: df[w] = df.get(w, 0) + 1
    q = list(dict.fromkeys(w for part in qtext for w in words(part, QUERY_WORDS)))   # per part: a long message doesn't push out its screenshot's text
    idf = {w: math.log(n / df[w]) for w in q if w in df and df[w] <= MAX_DF}
    # a group (a focus with the person's own instructions or files) is walled: a chat outside it isn't pointed at it (E37)
    scored = []
    for f in foci:
        if f["id"] in briefed or any(f is x[0] for x in out): continue
        shared = sorted(idf.keys() & prof[f["id"]], key=lambda w: (-idf[w], w))
        s = sum(idf[w] * (2 if w in named else 1) for w in shared)
        if debug and shared: print(f"debug {f['id']}: {s:.1f} {shared[:12]} names {sorted(named & set(shared))}", file=sys.stderr)
        nm = len(named & set(shared))   # two names ("Karim", "Ricky"), or one and two more words: one name alone is a coincidence
        if len(shared) >= MIN_SHARED and s >= MIN_SCORE and (nm >= 2 or (nm and len(shared) >= 3)): scored.append((s, f, shared))
    scored.sort(key=lambda x: -x[0])
    scored = [x for x in scored if x[0] >= SECOND * scored[0][0]]   # a runner-up far behind the best is its common words, not the subject
    out += [(f, "matched on " + ", ".join(ws[:6]), ws, round(s, 1)) for s, f, ws in scored]
    return out[:CAP_FOCI]

def block(hits, of, walled, posts, mine, t, files=False):
    th = thread_of(mine[0]); of_ids = {p["id"] for p in mine}
    lines = ["# What the hive already knows on this",
             "Shared working context of this hive (the focus cards and threads every agent reads), not the person's private memory. "
             + ("Matched by words, so it may" if memory.from_person(mine[0]) else "It may") + " be off the subject, and it may be stale: read the threads it names before you rely on it, "
             "and answer from the whole picture, not from one note."]
    last = {}; said = {}
    for p in posts:
        x = thread_of(p); last[x] = stamp(p.get("at"))
        if memory.from_person(p) and p["id"] not in of_ids: said[x] = p   # the person's own words: not a limited user's, a door's or a notice
    shown = set()
    kin = {str(p["parent"]) for p in mine if p.get("parent")}   # a thread the same chat started beside this one is its sibling, not news
    sib = {thread_of(p) for p in posts if kin and str(p.get("parent")) in kin and not memory.from_person(p)}
    cards = []   # filled after the rest, so a card gets the room the thread rows leave and not a fixed share (a dated checkpoint sat past a fixed cut in the 12111223d404 replay)
    for f, why, *_ in hits:
        ths = sorted((x for x in last if x != th and x not in sib and of(x) == f["id"] and not walled(x)), key=lambda x: -last[x])[:CAP_THREADS]
        lines.append(f"\n## Focus \"{f['name']}\" ({f['id']}; {why})")
        if f.get("aim"): lines.append("Aim: " + " ".join(f["aim"].split())[:300])
        c = card(f)
        if c:
            at = card_at(f)
            lines.append(f"Card, written {ago(t - at)} ago ({local(at)}):" if at else "Card:")
            cards.append((len(lines), f["id"], c)); lines.append("")
        shown |= set(ths)
        if ths:
            names = titles(set(ths), posts, t)
            st_of = status_lines(set(ths), t)
            lines.append("Its newest threads (`hive read --thread ID`):")
            for x in ths:
                row = f"- {x} \"{names.get(x, x)}\", last post {ago(t - last[x])} ago"
                if st_of.get(x): row += f"; status: {st_of[x][:160]}"
                if x in said:
                    s = " ".join(said_words(said[x]).split())
                    if s: row += f"; the person last said ({local(stamp(said[x].get('at')))}): \"{s[:SAID_MAX]}{'...' if len(s) > SAID_MAX else ''}\""
                lines.append(row)
    if files: lines += sent_files(posts, mine, shown, walled, t)
    texts = by_thread(posts, t)
    near = matching_files(posts, mine, walled, t, texts) if files else []
    chats = near + recent_chats(posts, mine, walled, t, texts)   # beside TOTAL_MAX: a long card doesn't push it out
    if len(lines) == 2 and not chats: return ""   # the head alone: no focus matched, no file and no chat to name
    room = (TOTAL_MAX - len("\n".join(lines)) - 80 * len(cards)) // max(1, len(cards))
    for i, fid, c in cards:
        most = max(CARD_MAX, room)
        lines[i] = c if len(c) <= most else c[:most].rsplit("\n", 1)[0] + "\n[...] (`hive focus show " + fid + "` for the rest)"
    out = "\n".join(lines)
    if len(out) > TOTAL_MAX: out = out[:TOTAL_MAX].rsplit("\n", 1)[0] + "\n[cut to fit]"
    return "\n".join([out] + chats)

def names(out):
    """The threads, focus cards and files a block names, for the log: what a later count checks the run opened."""
    return sorted({m for rx in (r'^- (\S+) "', r"^## Focus .*?\((\S+?);", r"^- ~/(files/\S+?),") for m in re.findall(rx, out or "", re.M)})

def newest(recs):
    """The focus records without the card texts a later one replaced: folding all 15,000 took over half of a run, and a run that is late hands over nothing."""
    last = {r.get("focus"): i for i, r in enumerate(recs) if r.get("kind") == "summary"}
    return [r for i, r in enumerate(recs) if r.get("kind") != "summary" or last[r.get("focus")] == i]

def early(t, ink=False):
    """The chat list as the last run left it (keep), for a start whose full look-up comes too late; "" when it is older than EARLY_S or missing.
    ink: the message is a drawing (drawing())."""
    try:
        with open(EARLY) as f: kept = json.load(f)
    except (OSError, ValueError): return ""
    if not (isinstance(kept, dict) and 0 <= t - stamp(kept.get("at")) < EARLY_S and kept.get("text")): return ""
    return "# What the hive already knows on this\nThe full look-up was too slow this time, so this is only the list of chats, and it may miss the last hours." + "\n" + (kept["text"].replace(CHATS_TELL, CHATS_INK) if ink else kept["text"])

def keep(text, t):
    """Saves the chat list for early(). Only from a chat outside every walled group, so the copy names no group's chats."""
    tmp = f"{EARLY}.{os.getpid()}"
    try:
        with open(tmp, "w") as f: json.dump({"at": t, "text": text.replace(CHATS_INK, CHATS_TELL)}, f)
        os.replace(tmp, EARLY)
    except OSError: pass

def withheld(a, t0, why):
    """A log line, and nothing printed, for a look-back the outside-post wall kept back: a sleeper got none, unseen (12111223d404)."""
    if a.at: return
    try:
        with open(LOG, "a") as f: f.write(json.dumps({"at": t0, "post": a.post, "who": a.who, "withheld": why}) + "\n")
    except OSError: pass

def asked_before(mine, t):
    """[(name, how many asks are about it)] for what these posts are about to change, from the asks there were at t. An ask one of these posts made itself is no old one."""
    ids = {p["id"] for p in mine}; out = {}
    items = {i: e for i, e in asks.ledger().items() if e.get("post") not in ids and stamp(e.get("when") or e.get("at") or 0) <= t}
    for p in mine: out = {**dict(askhint.named(said_words(p), items, not memory.from_person(p))), **out}
    return list(out.items())[:askhint.NAMES]

def main():
    ap = argparse.ArgumentParser(prog="livectx")
    ap.add_argument("--post", action="append", required=True); ap.add_argument("--for", dest="who")
    ap.add_argument("--agents", action="store_true", help="a post by one of this hive's agents counts too, not only the person's")
    ap.add_argument("--files", action="store_true", help="also name the files the person already sent in the chats shown")
    ap.add_argument("--asks", action="store_true", help="also name the page the post is about to change, with the hive asks about to run first")
    ap.add_argument("--early", action="store_true", help="print each part that is ready early, with END_EARLY after it, then the full block (the starter's way)")
    ap.add_argument("--at", type=float); ap.add_argument("--debug", action="store_true"); a = ap.parse_args()
    t0 = time.time(); t = a.at or t0
    posts = board_tail(t + 1); ids = set(a.post)
    mine = [p for p in posts if p.get("id") in ids and (memory.from_person(p) or (a.agents and brief(p)))]
    if a.agents:   # the starter's queued posts carry no text and no origin, so both checks are here
        if any(judging(p) for p in mine): return
        if memory.tainted([w for p in mine for w in memory.wakers(p)]): return withheld(a, t0, "waker")   # G1d: nor through a helper of an agent an outside post reached
    if not mine: return
    if a.who and memory.tainted([(a.who, None)], step=True): return withheld(a, t0, "agent")   # nor to one an outside post reached before, whoever wakes it now
    if a.early: print(early(t, drawing(mine)) + "\n" + END_EARLY, flush=True)   # after the checks above, never before them
    found, broke = [], None
    if a.asks:
        try: found = asked_before(mine, t)
        except Exception as e: broke = repr(e)[:200]   # the rest of the block still comes, and the log says why this part didn't
    before = askhint.hint(found)
    if a.early and before: print(before + "\n" + END_EARLY, flush=True)
    qtext = ["\n".join(said_words(p) if drawing([p]) else str(p.get("text") or "") for p in mine), file_text(mine)]   # a drawing's note alone is more than QUERY_WORDS
    recs = focus.records()
    if a.at: recs = [r for r in recs if stamp(r.get("at") or 0) <= t]
    st = focus.state(recs=newest(recs), posts=[])
    hits = pick(st, recs, posts, mine, qtext, t, a.debug) if any(memory.from_person(p) for p in mine) else pick_named(st, recs, posts, mine)
    of, (home, briefed, walled) = focus.focus_finder(st, posts), walls(st, recs, posts, thread_of(mine[0]))
    shut = lambda x: walled(x) or of(x) in briefed   # of() looks further up than walled(): a group chat's grandchild
    out = block(hits, of, shut, posts, mine, t, a.files)
    if before or out: print("\n\n".join(x for x in (before, out) if x))
    if a.at: return
    if CHATS_HEAD in out and not any(f.get("brief") and f["id"] in (home, of(thread_of(mine[0]))) for f in st["foci"]): keep(out[out.index(CHATS_HEAD):], t0)
    rec = {"at": t0, "post": a.post, "who": a.who, "foci": [h[0]["id"] for h in hits], "score": [h[3] for h in hits], **({"agents": True} if a.agents else {}), "named": names(out), **({"asks": [n for n, _ in found]} if found else {}), **({"asks_error": broke} if broke else {}), "ms": int((time.time() - t0) * 1000)}
    try:
        with open(LOG, "a") as f: f.write(json.dumps(rec) + "\n")
    except OSError: pass

if __name__ == "__main__": main()
