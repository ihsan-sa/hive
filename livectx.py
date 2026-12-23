#!/usr/bin/env python3
"""Live context: what the hive already knows on the subject of a person's new message, for the first prompt of the agent it wakes.
A fresh agent has none of the hive's working memory: asked "what is the strategy here" over a screenshot of an offer, it answered from
one old note and missed the live picture (another offer, a decision taken that week, two replies in), all of it on a focus card and in
that focus's newest threads (12111223d404). The words of the message, its attachments' names, the text of its images (tesseract) and
small text files are matched against each focus's name, aim, card and recent thread titles; the thread's own focus always counts.
For up to 2 foci it prints the card and the newest threads in it, with the person's latest words in each.

  livectx.py --post ID [--for NAME] [--at EPOCH] [--debug]   the block for the start prompt, or nothing
--at replays a past start: focus records and posts after it don't exist yet, and nothing is logged.
Stdlib only (tesseract and pdftotext are used when present). The starter runs it on a fresh start with a time limit, and a failure
here only means no block."""
import argparse, datetime as dt, json, math, os, re, shutil, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kb, focus, memory, zone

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
NOT_AGENTS = {"person", "hives", "box", "starter", "watchdog", "progress", "asks", "keeper-timer", "postland", "leftover-router"}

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

def board_tail(t):
    """Board posts of the last TAIL bytes, up to time t, in board order."""
    try:
        with open(focus.BOARD, "rb") as f:
            f.seek(max(0, f.seek(0, 2) - TAIL)); lines = f.read().decode("utf-8", "replace").splitlines()[1:]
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

def block(hits, of, walled, posts, mine, t):
    th = thread_of(mine[0]); of_ids = {p["id"] for p in mine}
    lines = ["# What the hive already knows on this",
             "Shared working context of this hive (the focus cards and threads every agent reads), not the person's private memory. "
             "Matched by words, so it may be off the subject, and it may be stale: read the threads it names before you rely on it, "
             "and answer from the whole picture, not from one note."]
    last = {}; said = {}
    for p in posts:
        x = thread_of(p); last[x] = stamp(p.get("at"))
        if memory.from_person(p) and p["id"] not in of_ids: said[x] = p   # the person's own words: not a limited user's, a door's or a notice
    cards = []   # filled after the rest, so a card gets the room the thread rows leave and not a fixed share (a dated checkpoint sat past a fixed cut in the 12111223d404 replay)
    for f, why, *_ in hits:
        ths = sorted((x for x in last if x != th and of(x) == f["id"] and not walled(x)), key=lambda x: -last[x])[:CAP_THREADS]
        lines.append(f"\n## Focus \"{f['name']}\" ({f['id']}; {why})")
        if f.get("aim"): lines.append("Aim: " + " ".join(f["aim"].split())[:300])
        c = card(f)
        if c:
            at = card_at(f)
            lines.append(f"Card, written {ago(t - at)} ago ({local(at)}):" if at else "Card:")
            cards.append((len(lines), f["id"], c)); lines.append("")
        if ths:
            names = titles(set(ths), posts, t)
            st_of = status_lines(set(ths), t)
            lines.append("Its newest threads (`hive read --thread ID`):")
            for x in ths:
                row = f"- {x} \"{names.get(x, x)}\", last post {ago(t - last[x])} ago"
                if st_of.get(x): row += f"; status: {st_of[x][:160]}"
                if x in said:
                    s = " ".join(re.sub(r"^(?:@[\w-]+[\s,:]*)+", "", re.sub(r"\(from [^)]{0,200}\)\s*", "", str(said[x].get("text") or ""))).split())
                    if s: row += f"; the person last said ({local(stamp(said[x].get('at')))}): \"{s[:SAID_MAX]}{'...' if len(s) > SAID_MAX else ''}\""
                lines.append(row)
    room = (TOTAL_MAX - len("\n".join(lines)) - 80 * len(cards)) // max(1, len(cards))
    for i, fid, c in cards:
        most = max(CARD_MAX, room)
        lines[i] = c if len(c) <= most else c[:most].rsplit("\n", 1)[0] + "\n[...] (`hive focus show " + fid + "` for the rest)"
    out = "\n".join(lines)
    return out if len(out) <= TOTAL_MAX else out[:TOTAL_MAX].rsplit("\n", 1)[0] + "\n[cut to fit]"

def main():
    ap = argparse.ArgumentParser(prog="livectx")
    ap.add_argument("--post", action="append", required=True); ap.add_argument("--for", dest="who")
    ap.add_argument("--at", type=float); ap.add_argument("--debug", action="store_true"); a = ap.parse_args()
    t0 = time.time(); t = a.at or t0
    posts = board_tail(t + 1); ids = set(a.post)
    mine = [p for p in posts if p.get("id") in ids and memory.from_person(p)]
    if not mine: return
    qtext = ["\n".join(str(p.get("text") or "") for p in mine), file_text(mine)]
    recs = focus.records()
    if a.at: recs = [r for r in recs if stamp(r.get("at") or 0) <= t]
    st = focus.state(recs=recs, posts=[])
    hits = pick(st, recs, posts, mine, qtext, t, a.debug)
    if hits: print(block(hits, focus.focus_finder(st, posts), walls(st, recs, posts, thread_of(mine[0]))[2], posts, mine, t))
    if a.at: return
    rec = {"at": t0, "post": a.post, "who": a.who, "foci": [h[0]["id"] for h in hits], "score": [h[3] for h in hits], "ms": int((time.time() - t0) * 1000)}
    try:
        with open(LOG, "a") as f: f.write(json.dumps(rec) + "\n")
    except OSError: pass

if __name__ == "__main__": main()
