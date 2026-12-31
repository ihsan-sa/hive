"""inksaid.py: the person's drawing goes in the waking prompt, so the agent opens the picture in its first turn.
A Send in a chat that already has posts woke an agent whose first turn was `hive read`, for the same lines the starter had in hand
(a4ce3, 14 test sends, 2026-12-30). starter.start() asks said(); None: the prompt says `hive read` first, as for every other post."""
import json, os, re
import memory

INK_PIC = re.compile(r"ink-[\w.-]+\.png")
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
