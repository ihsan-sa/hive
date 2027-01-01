"""inksaid.py: the person's drawing goes in the waking prompt, so the agent opens the picture in its first turn.
A Send in a chat that already has posts woke an agent whose first turn was `hive read`, for the same lines the starter had in hand
(a4ce3, 14 test sends, 2026-12-30). starter.start() asks said(); None: the prompt says `hive read` first, as for every other post."""
import json, os, re
import memory

INK_PIC = re.compile(r"ink-[\w.-]+\.png")
INK_FILE = re.compile(r"ink-(?!pic-)[\w.-]+\.(?:png|json)")
NEAR = 5000     # lines from the board's end
FEW, SHORT = 12, 3000   # posts and characters of a chat handed over with a drawing
MOST = 5600     # a longer post is read with `hive read`; the note about the drawing takes 2,000 of it
SLACK_S = 600   # lines on the board can be this far out of time order

def body(p):
    """The post as `hive read` shows it: its text and `file:` lines, or None if no drawing came with it or an agent passed it on."""
    if p.get("relay_of"): return None
    files = [f for f in p.get("files") or [] if isinstance(f, dict) and f.get("path")]
    if not any(INK_PIC.fullmatch(os.path.basename(f["path"])) for f in files): return None
    lines = [f"(replying to {p['reply_to']})"] if p.get("reply_to") else []
    text = "\n".join(lines + [str(p.get("text", "")).rstrip()] + [f"file: {f['path']} ({f.get('size', 0)} bytes)" for f in files]).strip()
    if note := memory.unrecorded(p): text += f"\n\n({note})"
    return text if len(text) < MOST else None

def said_words(p):
    """A post's own words: without the @names it opens with and the web app's header, which holds the person's address (an ink post's runs to
    2,100 characters; a copy or a reply has it further in). The ink header goes whole, by its own pattern: past a count of 2,000 it stayed, and
    its words ("json", "board") matched other chats' files."""
    text = str(p.get("text") or "")
    for head in (memory.BTW_HEAD, memory.WEB): text = head.sub(lambda m: "" if ", ink: " in m[0] else m[0], text)   # a bare "(web app)" may be the person's words
    text = re.sub(r"\(from \S+@[^)]{0,2000}\)\s*", "", text)
    return re.sub(r"^(?:@[\w-]+[\s,:]*)+", "", text.strip()).strip()

NOTE_LINE = re.compile(r"✎.*|\[board: (?:hint|check|next|show|auto)\] sheet \S+")   # what the page writes with a drawing: what was drawn on, and the board's own buttons

def wordless(board, posts):
    """Did the person send a drawing and type nothing with it? Then nothing but the picture says what it is about, and what the starter looks
    up is matched on the page's own note: of 5 new agents 3 read another chat first and the middle wait was 19.7 s (a4ce3, 2026-12-31).
    A voice memo or any other file with it counts as words, and so does the Tutor button's course and topic."""
    ids = {p.get("id") for p in posts}; left = set(ids)
    if not left or None in left or any(str(p.get("from", "")).lower() != "person" for p in posts): return False
    for n, ln in enumerate(memory.backwards(board)):   # a waking post is near the board's end; one that isn't is answered with the lists
        if n > NEAR or not left: break
        if not any(i.encode() in ln for i in left): continue
        try: p = json.loads(ln)
        except ValueError: continue
        if not isinstance(p, dict) or p.get("id") not in left: continue
        names = [os.path.basename(str(f.get("path") or "")) if isinstance(f, dict) else "" for f in p.get("files") or []]
        if not memory.from_person(p) or p.get("relay_of") or not any(INK_PIC.fullmatch(x) for x in names) or not all(INK_FILE.fullmatch(x) for x in names): return False
        if any(l.strip() and not NOTE_LINE.fullmatch(l.strip()) for l in said_words(p).split("\n")): return False
        left.discard(p["id"])
    return not left

def misprinted(board, p):
    """Would `hive read` mark this post's signature bad or withdrawn?"""
    if not p.get("sig"): return False
    try: import signed
    except ImportError: return False   # a copied Hive without it: `hive read` marks nothing either
    nonce = str(p["sig"].get("nonce") or "").encode() if isinstance(p["sig"], dict) else b""
    with open(board, "rb") as f: same = [json.loads(l) for l in f if nonce in l] if nonce else []   # one signature on two posts: the later is a copy
    return signed.line(signed.check(p, signed.first_nonces(q for q in same if isinstance(q, dict))), p).startswith("✗")

def before(board, post):
    """(the newest posts of the drawing's chat before it, oldest first, as `hive read` shows them; are they all there are), for a new agent:
    4 of 5 spent a turn on reading them. It stops at FEW posts or SHORT characters, and at one that came from outside, was passed on or isn't
    on the list of what the person sent, or is rootwarden's (checked against its own ledger), or is badly signed: `hive read` shows those with what is to be said of them. None if that leaves nothing."""
    tid = post.get("thread") or post["id"]; key, seen, out, size, whole = str(tid).encode(), False, [], 0, True
    for ln in memory.backwards(board):
        if key not in ln: continue
        try: p = json.loads(ln)
        except ValueError: continue
        if not isinstance(p, dict) or (p.get("thread") or p.get("id")) != tid: continue
        if p.get("id") == post["id"]: seen = True; continue
        if not seen: return None
        if p.get("relay_of") or str(p.get("from", "")).lower() == "rootwarden" or memory.outside(p) or memory.unrecorded(p, exact=True) or misprinted(board, p): whole = False; break
        text = str(p.get("text") or "").lstrip(); at = m.end() if (m := memory.PREFIX.match(text)) else 0   # the @name it opens with
        for head in (memory.BTW_HEAD, memory.WEB):   # the web app's header after it: the person's address, and 2,000 characters on how to answer a drawing
            if h := head.match(text, at): text = text[:at] + text[h.end():].lstrip(); break
        row = "\n".join([f"[{p.get('id')} {str(p.get('at'))[:16]}Z] {p.get('from')}: {text.strip()}"] + [f"file: {f['path']}" for f in p.get("files") or [] if isinstance(f, dict) and f.get("path")])
        row = "\n  ".join(row.encode("utf-8", "replace").decode().replace("\0", "").splitlines())   # indented: a post can't pass for two; a NUL or half a character in one would stop the start
        size += len(row)
        if len(out) == FEW or size > SHORT: whole = False; break
        out.append(row)
        if p.get("id") == tid: break   # the chat's first post
    return ("\n\n".join(reversed(out)), whole) if out else None

def said(board, posts, epoch, name=None, slept=None):
    """The one waking post's text if it is the person's drawing in a chat with earlier posts, and the agent has nothing else to read there.
    slept: a sleeper's last run. It has read the thread up to that run's start, if the run was in this thread; a post since then that isn't
    its own may be unread (one that came during the run too: only posts that name it are handed over), so then None. A new agent is told
    the thread has earlier posts; None if anything came after the drawing. epoch: the starter's reader of a post's time."""
    if len(posts) != 1 or str(posts[0].get("from", "")).lower() != "person": return None
    pid = posts[0]["id"]; tid = posts[0].get("thread") or pid
    if tid == pid: return None   # it starts its thread: thread_alone's case
    since = None
    if slept is not None:
        since = epoch(str(slept.get("at")))
        if since is None or not slept.get("ended") or slept.get("thread") != tid: return None
    text, key = None, tid.encode()
    for ln in memory.backwards(board):   # newest first; the whole 113 MB board takes 0.08 s
        if key not in ln: continue
        try: p = json.loads(ln)
        except ValueError: continue
        if not isinstance(p, dict) or (p.get("thread") or p.get("id")) != tid: continue
        if p.get("id") == pid:
            text = body(p)
            if text is None or slept is None: return text
            continue
        at = epoch(str(p.get("at"))) or 0
        if text is not None and at < since - SLACK_S: return text
        if slept is not None and (str(p.get("from", "")).lower() == name or p.get("id") == slept.get("post") or at < since): continue
        return None
    return text
