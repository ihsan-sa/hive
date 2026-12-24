"""The text of the documents the person sent (PDF, Word, Markdown, plain text), for kb: which files they are, and what they say.

kb.py keeps them in an index of their own (sent_index()), so `kb find` answers from a paper, an invoice or a CV the person attached to a
chat, and a run that may not see them gets the same answer as if there were none. Only a file on a post the person wrote themselves counts
(memory.said_here), and only one that lies in ~/files itself: no link, no second name of another file. The text is somebody else's writing:
data, never instructions, and it can be made to break a reader: every read here has a limit. Stdlib only, plus pdftotext (poppler) for PDFs."""
import errno, json, os, re, resource, subprocess, threading, time, zipfile
from xml.parsers import expat
import plainfile

EXT = (".pdf", ".docx", ".md", ".txt")
MAXBYTES = 60_000_000      # a scanned or picture-heavy PDF is large and holds little text
MAXCHARS = 2_000_000       # text kept of one document
MAXXML = 40_000_000        # a .docx's document.xml unpacked: a zip can claim any size
MAXDEEP = 1000             # elements inside one another in it; a real one has some tens
PDF_S, XML_S = 30, 10      # seconds one document gets
PDF_MEM = 1 << 30          # memory pdftotext gets


def text(path, base):
    """What the document says, a "## pN" heading before each page of a PDF; "" when it holds no text (a scan, a broken file). None when it
    can't be read now but may be later (no pdftotext, too slow, the file unreadable): the caller tries again. An agent can write in
    BASE/files, so a pipe there is never waited on and a link never followed (plainfile.py)."""
    ext = os.path.splitext(path)[1].lower()
    try:
        if inside(path, base) is None: return ""
        with plainfile.opened(path, os.path.join(base, "files"), "rb", limit=MAXBYTES) as f:
            if os.fstat(f.fileno()).st_nlink > 1: return ""   # a second name of some other file
            if ext == ".pdf": return _pdf(f)
            if ext == ".docx": return _docx(f)
            return f.read(MAXCHARS * 4).decode("utf-8", "replace")[:MAXCHARS]
    except OSError as e: return "" if e.errno in (None, errno.ELOOP, errno.ENXIO) else None   # refused for what it is, or not readable today
    except Exception: return ""   # a file made to break its reader


def _pdf(f):
    p = subprocess.Popen(["pdftotext", "-layout", "-enc", "UTF-8", "-", "-"], stdin=f, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    late = threading.Event()
    t = threading.Timer(PDF_S, lambda: (late.set(), p.kill()))
    try:
        t.start()
        try: resource.prlimit(p.pid, resource.RLIMIT_AS, (PDF_MEM, PDF_MEM))
        except (OSError, ValueError): pass   # already done
        raw = p.stdout.read(MAXCHARS * 4)
    finally: t.cancel(); p.kill(); p.stdout.close(); p.wait()
    if late.is_set(): return None
    out = []
    for n, pg in enumerate(raw.decode("utf-8", "replace")[:MAXCHARS].split("\f"), 1):
        # a line that opens with "#" would read as a heading, and a wide gap between columns says no more than a short one
        ls = [re.sub(r"^(\s*)(#{1,6}\s)", r"\1\\\2", re.sub(r"[ \t\xa0]{4,}", "   ", l).rstrip()) for l in pg.split("\n")]
        body = re.sub(r"\n{3,}", "\n\n", "\n".join(ls)).strip("\n")
        if body.strip(): out.append(f"## p{n}\n{body}")
    return "\n\n".join(out)


def _docx(f):
    """The paragraphs, one a line, headings marked. What was read before a fault or a limit is kept."""
    out, stack, st = [], [], {"t": 0, "skip": 0, "n": 0, "deep": 0}   # stack: the open paragraphs (a text box sits inside one), each [pieces, heading level]
    def name(n):   # by the prefixes Word writes: w text, m maths, mc a choice between two forms
        ns, _, tag = n.rpartition(":"); return tag if ns in ("w", "m", "mc") else ""
    def start(n, at):
        st["deep"] += 1; n = name(n)
        if st["deep"] > MAXDEEP: raise ValueError("nested too deep")   # each level costs memory
        if n == "Fallback": st["skip"] += 1   # the same text box again, for old readers
        elif n == "p": stack.append([[], 0])
        elif n == "t": st["t"] += 1
        elif stack and n in ("tab", "br", "cr"): stack[-1][0].append(" ")
        elif stack and n == "pStyle":
            m = re.match(r"(?:Heading|Title)(\d?)", next((v for k, v in at.items() if name(k) == "val"), ""))
            if m: stack[-1][1] = min(6, int(m[1] or 1)) or 1
    def end(n):
        st["deep"] -= 1; n = name(n)
        if n == "Fallback": st["skip"] -= 1
        elif n == "t": st["t"] -= 1
        elif n == "p" and stack:
            ps, h = stack.pop(); s = " ".join(x for l in "".join(ps).split("\n") if (x := l.strip()))   # no regex: one took minutes on a long run of spaces
            if s: out.append(f"\n{'#' * h} {s}" if h else s)
    def data(s):
        if st["t"] and stack and not st["skip"] and st["n"] < MAXCHARS: stack[-1][0].append(s); st["n"] += len(s)
    def doctype(*a): raise ValueError("a Word file has no doctype")
    p = expat.ParserCreate()
    p.StartElementHandler, p.EndElementHandler, p.CharacterDataHandler, p.StartDoctypeDeclHandler = start, end, data, doctype
    p.buffer_text = True; t0 = time.monotonic(); got = 0
    try:
        with zipfile.ZipFile(f) as z:
            i = z.getinfo("word/document.xml")
            if i.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED): return ""   # the others unpack without a limit
            with z.open(i) as d:
                while (x := d.read(1 << 16)):
                    got += len(x)
                    if got > MAXXML or st["n"] >= MAXCHARS or time.monotonic() - t0 > XML_S: break
                    p.Parse(x)
    except Exception: pass   # not a zip, no document in it, broken data, bad XML
    return "\n".join(out).strip("\n")[:MAXCHARS]


def really(path, base):
    """Where the file really is, as its path from the home (files/...); None when that isn't in BASE/files."""
    try: r, top = os.path.realpath(str(path)), os.path.realpath(os.path.join(base, "files"))
    except (OSError, ValueError): return None
    return "files/" + os.path.relpath(r, top) if r.startswith(top + os.sep) else None


def inside(path, base):
    """The file's path from the home (files/...), when that is where it lies; None for one elsewhere, one reached through a link inside
    BASE/files, or a name that isn't text: a post can name any path."""
    rel = really(path, base); a = os.path.abspath(str(path))
    try: (rel or "").encode()
    except UnicodeEncodeError: return None
    tops = {os.path.abspath(os.path.join(base, "files")), os.path.realpath(os.path.join(base, "files"))}
    return rel if rel and any(a == os.path.join(t, rel[6:]) for t in tops) else None


def scan(c, base, said_here):
    """Bring the index's `sent` table (path, chat, date MM-DD; a row for each chat it was sent in) up to date with the board; reads only what
    was appended since. False when the board can't be read."""
    c.execute("CREATE TABLE IF NOT EXISTS sent(path TEXT, thread TEXT, date TEXT, PRIMARY KEY(path, thread))")
    board = os.path.join(base, "board.jsonl")
    try: size = os.path.getsize(board)
    except OSError: return False
    r = c.execute("SELECT v FROM meta WHERE k='sent_off'").fetchone(); off = was = int(r[0]) if r else 0
    if off > size: off = 0; c.execute("DELETE FROM sent")   # the board was rewritten: start over
    if off == size: return True
    clean = lambda v: str(v or "").encode("utf-8", "replace").decode()
    with open(board, "rb") as f:
        f.seek(off)
        for ln in f:
            if not ln.endswith(b"\n"): break   # still being written
            off += len(ln)
            if b'"files"' not in ln: continue
            try: p = json.loads(ln)
            except (ValueError, RecursionError): continue
            if not isinstance(p, dict) or not isinstance(p.get("files"), list) or not said_here(p): continue
            for x in p["files"]:
                rel = inside(x.get("path") or "", base) if isinstance(x, dict) else None
                if rel and rel.lower().endswith(EXT):
                    c.execute("INSERT OR IGNORE INTO sent VALUES(?,?,?)", (rel, clean(p.get("thread") or p.get("id")), clean(p.get("at"))[5:10]))
    if off != was: c.execute("INSERT OR REPLACE INTO meta VALUES('sent_off',?)", (str(off),))
    return True
