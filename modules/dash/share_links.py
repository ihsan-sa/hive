#!/usr/bin/env python3
"""Share links: a chat's share page (share.py, already scrubbed and checked by its owner in the preview) kept as a snapshot behind /s/ID.

Two kinds: "anyone" (whoever has the link) and "people" (only the emails listed; the reader proves the email by signing in at
the app's door). A third, "chat", is no snapshot: a live chat link (dash.py live_*, behind web.json "live_share"), where the emails
listed read the conversation as it goes on and write in it, as an outside guest. The owner can turn a link off any time; that
deletes the snapshot. Nothing is sent anywhere: the app shows
the link and the owner passes it on (copy, or their own mail app).

Store: ~/.hive/shares/index.json {id: record} and ~/.hive/shares/ID.html (0600). Used by dash.py: POST /api/share-link,
POST /api/share-unlink, POST /api/share-update, GET /api/share-links, GET /s/ID. E377: Settings lists every link (links with no thread),
turns one or all off (off, off_all), and makes a snapshot again under the same address (update): a chat's page from the chat as it
is now with the removals the owner chose (the record's opts), a page on its own from the page its Share dialog holds. A page shared on its own with named people may carry model_cap (E379): its
page asks a small model at /si/ID/ask, up to that many questions a day (may_ask), each logged with the guest email in asks.jsonl. Tests: the share link checks in test_app.py and web/test/run_share.py."""
import hashlib, json, os, re, secrets, tempfile, threading, time
from pathlib import Path

LOCK = threading.Lock()
ID = re.compile(r"[A-Za-z0-9_-]{22}")
EMAIL = re.compile(r"[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+")
MAX_PEOPLE, MAX_LINKS = 25, 500
KINDS = ("anyone", "people", "chat")
DAILY, GAP_S = 40, 10   # a live chat link: at most DAILY guest messages a day, one every GAP_S seconds
THREAD_DAILY = 60       # and every live chat link on one conversation together: each message can wake an Opus run
MODEL_CAP_MAX, ASK_GAP_S = 200, 3   # E379: a people page link may ask the model up to its own model_cap a day (the owner sets it), one every ASK_GAP_S
ASK_DAILY = 300         # and every link together, whatever their caps say
_ASKING, _REFUSED = set(), {}   # E379: links with a question out now (one at a time); when each link+email last had a refusal logged


def _dir(home): return Path(home) / ".hive" / "shares"


def _load(home):
    try:
        v = json.loads((_dir(home) / "index.json").read_text())
        return v if isinstance(v, dict) else {}
    except (OSError, ValueError):
        return {}


def _save(home, idx):
    d = _dir(home); d.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd, tmp = tempfile.mkstemp(dir=d, prefix=".index-")
    with os.fdopen(fd, "w") as f: json.dump(idx, f, indent=1)
    os.replace(tmp, d / "index.json")


NEVER = "this chat was allowed to read your connected apps, so it can't be shared"


def private(home, thread):
    """E456: has this chat ever been allowed to read the owner's connected apps (core/apps.py, ~/.hive/apps.json)? Then what it holds may
    quote their mail, so it is never shared, not even after the switch goes off. Read here and not through core/apps.py, so it still holds
    with that file gone. A file that can't be read counts as yes, for every chat; no file at all is an install that never used it."""
    try: s = json.loads((Path(home) / ".hive" / "apps.json").read_text())
    except FileNotFoundError: return False
    except (OSError, ValueError): return True
    if not isinstance(s, dict) or not isinstance(s.get("chats", {}), dict): return True
    c = s.get("chats", {}).get(str(thread))
    return c is not None and (not isinstance(c, dict) or bool(c.get("ever")) or c.get("on") is not False)


def emails_of(v):
    """A list, or text with commas, spaces or semicolons, as lowercase emails in order without repeats. ValueError names a bad one."""
    parts = v if isinstance(v, list) else re.split(r"[\s,;]+", str(v or ""))
    out = []
    for p in parts:
        p = str(p).strip().strip("<>").lower()
        if not p: continue
        if not EMAIL.fullmatch(p) or len(p) > 120: raise ValueError(f"{p[:60]} isn't an email address")
        if p not in out: out.append(p)
    if len(out) > MAX_PEOPLE: raise ValueError(f"at most {MAX_PEOPLE} people per link")
    return out


def public(rec):
    """What the app shows about a link: never the page itself."""
    out = {k: rec.get(k) for k in ("id", "thread", "title", "kind", "what", "emails", "made_at", "made_by", "opened", "last_open", "sent", "model_cap", "asked", "updated_at", "src")
           if k not in ("what", "model_cap", "asked", "updated_at", "src") or rec.get(k)}
    if isinstance(rec.get("opts"), dict) and rec.get("kind") in ("anyone", "people") and rec.get("what") != "page": out["remade"] = True   # E377: Update link can make it again from its chat
    return out


def model_cap_of(v):
    """The owner's daily cap of model questions for a link: a whole number 0..MODEL_CAP_MAX (0 or nothing: the page can't ask)."""
    if v in (None, "", False): return 0
    if isinstance(v, bool) or not isinstance(v, (int, str)) or not str(v).strip().isdigit(): raise ValueError("questions a day: a whole number")
    n = int(str(v).strip())
    if n > MODEL_CAP_MAX: raise ValueError(f"at most {MODEL_CAP_MAX} questions a day")
    return n


def make(home, thread, html, title, kind, emails=(), by="", what="", model_cap=0, opts=None, src=None):
    """A link. kind "chat" keeps no page (html is ignored): the guest page reads the conversation live.
    what "page" (E376): html is one page on its own (share.page), not the conversation's share page.
    model_cap (E379): only on a people link, how many questions a day its page may ask the model (dash.py /si/ID/ask).
    opts (E377): how a chat's page was built ({"remove": [post ids], "files": bool}), kept so Update link builds it the same way.
    src (E377): on a page on its own, which page it is (a file's name, a titled block's title), so its Share dialog offers Update link
    only on links to that same page; an untitled block has none and gets no Update link."""
    if kind not in KINDS: raise ValueError("who can open it: anyone, people or chat")
    model_cap = model_cap_of(model_cap)
    if model_cap and (kind != "people" or what != "page"): raise ValueError("only a page shared on its own with named people can ask the model")
    emails = emails_of(emails) if kind in ("people", "chat") else []
    if kind in ("people", "chat") and not emails: raise ValueError("add at least one email")
    if kind == "chat": html = ""
    with LOCK:
        if private(home, thread): raise ValueError(NEVER)   # asked under the lock end_for takes, so no link slips in while the switch goes on
        idx = _load(home)
        if len(idx) >= MAX_LINKS: raise ValueError(f"{MAX_LINKS} links are on; turn some off first")
        i = secrets.token_urlsafe(16)   # 22 characters, 128 bits: not guessable
        d = _dir(home); d.mkdir(parents=True, exist_ok=True, mode=0o700)
        f = d / f"{i}.html"
        fd = os.open(f, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as o: o.write(html)
        rec = {"id": i, "thread": thread, "title": str(title or "")[:120], "kind": kind, "emails": emails,
               "made_at": int(time.time()), "made_by": str(by or "")[:80], "opened": 0, "last_open": None}
        if what == "page" and kind != "chat":
            rec["what"] = "page"
            if isinstance(src, str) and src.strip(): rec["src"] = src.strip()[:200]
        if model_cap: rec["model_cap"] = model_cap
        if isinstance(opts, dict) and kind != "chat" and what != "page":
            rec["opts"] = {"remove": [x for x in opts.get("remove") or [] if isinstance(x, str)][:2000], "files": opts.get("files") is not False}
        idx[i] = rec; _save(home, idx)
    return public(rec)


def links(home, thread=None):
    return sorted((public(r) for r in _load(home).values() if thread in (None, r.get("thread"))), key=lambda r: -(r.get("made_at") or 0))


def off(home, i):
    """Turns a link off: the record and its page are gone. False if there was no such link."""
    if not isinstance(i, str) or not ID.fullmatch(i): return False
    with LOCK:
        idx = _load(home)
        if idx.pop(i, None) is None: return False
        _save(home, idx)
        try: (_dir(home) / f"{i}.html").unlink()
        except FileNotFoundError: pass
    return True


def update(home, i, html, title=None, opts=None):
    """E377: a snapshot link's page made again under the same id, so the address the owner sent shows the new page. The record stays
    (who may open it, its opens); updated_at says when. A live chat link has no snapshot. None if there is no such link."""
    if not isinstance(i, str) or not ID.fullmatch(i): return None
    with LOCK:
        idx = _load(home); rec = idx.get(i)
        if not rec: return None
        if private(home, rec.get("thread")): raise ValueError(NEVER)
        if rec.get("kind") == "chat": raise ValueError("a live chat link has no snapshot: it already shows the conversation as it goes")
        d = _dir(home); fd, tmp = tempfile.mkstemp(dir=d, prefix=".page-")   # 0600, swapped in whole: a reader never gets half a page
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as o: o.write(html)
            os.replace(tmp, d / f"{i}.html")
        except BaseException:
            try: os.unlink(tmp)
            except FileNotFoundError: pass
            raise
        if title: rec["title"] = str(title)[:120]
        if isinstance(opts, dict) and rec.get("what") != "page":
            rec["opts"] = {"remove": [x for x in opts.get("remove") or [] if isinstance(x, str)][:2000], "files": opts.get("files") is not False}
        rec["updated_at"] = int(time.time()); _save(home, idx)
    return public(rec)


def end_for(home, thread):
    """E456: every link of one chat off, a page's and a live one's too. How many there were."""
    with LOCK:
        idx = _load(home); mine = [i for i, r in idx.items() if isinstance(r, dict) and r.get("thread") == thread]
        if not mine: return 0
        _save(home, {i: r for i, r in idx.items() if i not in mine})
        for i in mine:
            if not ID.fullmatch(str(i)): continue
            try: (_dir(home) / f"{i}.html").unlink()
            except FileNotFoundError: pass
    return len(mine)


def off_all(home):
    """E377: every link off at once (Settings, Turn off all): the records and their pages are gone. How many there were."""
    with LOCK:
        idx = _load(home)
        if not idx: return 0
        _save(home, {})
        for i in idx:
            if not ID.fullmatch(str(i)): continue
            try: (_dir(home) / f"{i}.html").unlink()
            except FileNotFoundError: pass
    return len(idx)


def get(home, i):
    """(record, page) for a live link, else (None, None)."""
    if not isinstance(i, str) or not ID.fullmatch(i): return None, None
    rec = _load(home).get(i)
    if not rec or private(home, rec.get("thread")): return None, None   # both doors (dash.py shared(), share_funnel.py) read links here
    try: return rec, (_dir(home) / f"{i}.html").read_text(encoding="utf-8")
    except OSError: return None, None


def guest_name(email):
    """The name a live chat guest posts under: guest-, their email's first part (letters only) and a short tag of the whole email, so
    bob@a and b.o.b@b don't share a name. Never a name of this Hive (no agent code has a hyphen), so core/memory.py outside() counts
    every post of theirs as outside."""
    e = str(email or "").strip().lower()
    part = re.sub(r"[^a-z]", "", e.split("@", 1)[0])[:14] or "reader"
    tag = "".join(chr(97 + b % 26) for b in hashlib.sha256(e.encode()).digest()[:3])
    return f"guest-{part}-{tag}"


def may_send(home, i, daily=DAILY):
    """Counts one guest message on a live chat link, or returns why not: the link is off, too soon after the last, or the day's cap."""
    with LOCK:
        idx = _load(home); rec = idx.get(i)
        if not rec or rec.get("kind") != "chat" or private(home, rec.get("thread")): return "This link is off."
        now, day = time.time(), time.strftime("%Y-%m-%d")
        if now - float(rec.get("last_sent") or 0) < GAP_S: return f"One message every {GAP_S} seconds, please."
        sent = rec.get("sent") if isinstance(rec.get("sent"), dict) and day in rec["sent"] else {day: 0}
        if sent[day] >= daily: return "That's today's limit of messages on this link. It opens again tomorrow."
        on_thread = sum(int(r["sent"][day]) for r in idx.values() if isinstance(r, dict) and r.get("kind") == "chat"
                        and r.get("thread") == rec.get("thread") and isinstance(r.get("sent"), dict) and day in r["sent"])
        if on_thread >= THREAD_DAILY: return "That's today's limit of messages on this conversation. It opens again tomorrow."
        rec["sent"], rec["last_sent"] = {day: sent[day] + 1}, now
        _save(home, idx)
    return None


def may_ask(home, i, email, total=ASK_DAILY):
    """E379: counts one model question on a people link, or returns (status, why not): 403 if this link's page can't ask or the email
    isn't on it, 429 too soon after the last, past the link's own daily cap, or past every link's together (total)."""
    e = str(email or "").strip().lower()
    with LOCK:
        idx = _load(home); rec = idx.get(i)
        if not rec or rec.get("kind") != "people" or rec.get("what") != "page": return 403, "This link's page can't ask the model."
        cap = int(rec.get("model_cap") or 0)
        if cap <= 0: return 403, "This link's page can't ask the model."
        if not e or e not in (rec.get("emails") or []): return 403, "Only the people this was shared with can ask."
        now, day = time.time(), time.strftime("%Y-%m-%d")
        if i in _ASKING or now - float(rec.get("last_ask") or 0) < ASK_GAP_S: return 429, "One question at a time, please: wait a few seconds."
        asked = rec.get("asked") if isinstance(rec.get("asked"), dict) and day in rec["asked"] else {day: 0}
        if asked[day] >= cap: return 429, f"That's today's {cap} questions on this link. It opens again tomorrow."
        every = sum(int(r["asked"][day]) for r in idx.values() if isinstance(r, dict) and isinstance(r.get("asked"), dict) and day in r["asked"])
        if every >= total: return 429, "That's today's limit of questions on this app. It opens again tomorrow."
        rec["asked"], rec["last_ask"] = {day: asked[day] + 1}, now
        _save(home, idx)
        _ASKING.add(i)
    return None


def ask_done(home, i, refund=False):
    """E379: after may_ask let a question through, whatever happened to it. refund: it never reached the model, so it gives
    its count back to today's cap."""
    with LOCK:
        _ASKING.discard(i)
        if not refund: return
        idx = _load(home); rec = idx.get(i); day = time.strftime("%Y-%m-%d")
        if rec and isinstance(rec.get("asked"), dict) and int(rec["asked"].get(day) or 0) > 0:
            rec["asked"] = {day: int(rec["asked"][day]) - 1}; _save(home, idx)


def log_ask(home, i, email, question, ok, why=""):
    """E379: every model question, answered or not, in ~/.hive/shares/asks.jsonl (0600): when, which link, the guest's email, the question."""
    if not ok:   # a refusal is logged once per link, email and reason per ASK_GAP_S, so a page in a loop can't fill the disk
        k, now = (i, str(email or "").lower(), str(why)[:60]), time.time()
        with LOCK:
            if now - _REFUSED.get(k, 0) < ASK_GAP_S: return
            if len(_REFUSED) > 5000: _REFUSED.clear()
            _REFUSED[k] = now
    d = _dir(home); d.mkdir(parents=True, exist_ok=True, mode=0o700)
    line = json.dumps({"at": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "id": i, "email": str(email or "")[:120], "q": str(question or "")[:300],
                       "ok": bool(ok), **({"why": str(why)[:200]} if why else {})}) + "\n"
    with LOCK:
        fd = os.open(d / "asks.jsonl", os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
        with os.fdopen(fd, "a", encoding="utf-8") as f: f.write(line)


def opened(home, i, n=1):
    """n: several opens written at once (share_funnel.py counts its own and hands them over every so often)."""
    with LOCK:
        idx = _load(home)
        if i in idx:
            idx[i]["opened"] = int(idx[i].get("opened") or 0) + n; idx[i]["last_open"] = int(time.time()); _save(home, idx)


def may_open(rec, owner, email):
    """"ok", "signin" (a people link and no signed-in email) or "other" (signed in as someone not on it).
    owner: the request is the app's own person (local, tailnet, or a sign-in already on the app's list)."""
    if owner or rec.get("kind") == "anyone": return "ok"
    if not email: return "signin"
    return "ok" if str(email).strip().lower() in (rec.get("emails") or []) else "other"


# The page runs in a sandbox with no origin of its own: its replay script runs, but it can't read the app's cookies or call the app.
HEADERS = {"Content-Security-Policy": "sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox; default-src 'none'; img-src data:; media-src data:; "
                                      "style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-src data: blob:; child-src data: blob:; form-action 'none'; base-uri 'none'",
           "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"}


def note_page(title, words):
    esc = lambda s: str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    return ('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex">'
            f'<title>{esc(title)}</title><body style="font:17px/1.5 system-ui,sans-serif;margin:4em auto;max-width:32em;padding:0 1em">'
            f'<h1 style="font-size:1.3em">{esc(title)}</h1><p>{esc(words)}</p></body>')
