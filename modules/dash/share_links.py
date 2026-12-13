#!/usr/bin/env python3
"""Share links: a chat's share page (share.py, already scrubbed and checked by its owner in the preview) kept as a snapshot behind /s/ID.

Two kinds: "anyone" (whoever has the link) and "people" (only the emails listed; the reader proves the email by signing in at
the app's door). A third, "chat", is no snapshot: a live chat link (dash.py live_*, behind web.json "live_share"), where the emails
listed read the conversation as it goes on and write in it, as an outside guest. The owner can turn a link off any time; that
deletes the snapshot. Nothing is sent anywhere: the app shows
the link and the owner passes it on (copy, or their own mail app).

Store: ~/.hive/shares/index.json {id: record} and ~/.hive/shares/ID.html (0600). Used by dash.py: POST /api/share-link,
POST /api/share-unlink, GET /api/share-links, GET /s/ID. Tests: the share link checks in test_app.py and web/test/run_share.py."""
import hashlib, json, os, re, secrets, tempfile, threading, time
from pathlib import Path

LOCK = threading.Lock()
ID = re.compile(r"[A-Za-z0-9_-]{22}")
EMAIL = re.compile(r"[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+")
MAX_PEOPLE, MAX_LINKS = 25, 500
KINDS = ("anyone", "people", "chat")
DAILY, GAP_S = 40, 10   # a live chat link: at most DAILY guest messages a day, one every GAP_S seconds
THREAD_DAILY = 60       # and every live chat link on one conversation together: each message can wake an Opus run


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
    return {k: rec.get(k) for k in ("id", "thread", "title", "kind", "what", "emails", "made_at", "made_by", "opened", "last_open", "sent") if k != "what" or rec.get(k)}


def make(home, thread, html, title, kind, emails=(), by="", what=""):
    """A link. kind "chat" keeps no page (html is ignored): the guest page reads the conversation live.
    what "page" (E376): html is one page on its own (share.page), not the conversation's share page."""
    if kind not in KINDS: raise ValueError("who can open it: anyone, people or chat")
    emails = emails_of(emails) if kind in ("people", "chat") else []
    if kind in ("people", "chat") and not emails: raise ValueError("add at least one email")
    if kind == "chat": html = ""
    with LOCK:
        idx = _load(home)
        if len(idx) >= MAX_LINKS: raise ValueError(f"{MAX_LINKS} links are on; turn some off first")
        i = secrets.token_urlsafe(16)   # 22 characters, 128 bits: not guessable
        d = _dir(home); d.mkdir(parents=True, exist_ok=True, mode=0o700)
        f = d / f"{i}.html"
        fd = os.open(f, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as o: o.write(html)
        rec = {"id": i, "thread": thread, "title": str(title or "")[:120], "kind": kind, "emails": emails,
               "made_at": int(time.time()), "made_by": str(by or "")[:80], "opened": 0, "last_open": None}
        if what == "page" and kind != "chat": rec["what"] = "page"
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


def get(home, i):
    """(record, page) for a live link, else (None, None)."""
    if not isinstance(i, str) or not ID.fullmatch(i): return None, None
    rec = _load(home).get(i)
    if not rec: return None, None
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
        if not rec or rec.get("kind") != "chat": return "This link is off."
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


def opened(home, i):
    with LOCK:
        idx = _load(home)
        if i in idx:
            idx[i]["opened"] = int(idx[i].get("opened") or 0) + 1; idx[i]["last_open"] = int(time.time()); _save(home, idx)


def may_open(rec, owner, email):
    """"ok", "signin" (a people link and no signed-in email) or "other" (signed in as someone not on it).
    owner: the request is the app's own person (local, tailnet, or a sign-in already on the app's list)."""
    if owner or rec.get("kind") == "anyone": return "ok"
    if not email: return "signin"
    return "ok" if str(email).strip().lower() in (rec.get("emails") or []) else "other"


# The page runs in a sandbox with no origin of its own: its replay script runs, but it can't read the app's cookies or call the app.
HEADERS = {"Content-Security-Policy": "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox; default-src 'none'; img-src data:; media-src data:; "
                                      "style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-src data: blob:; child-src data: blob:; form-action 'none'; base-uri 'none'",
           "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"}


def note_page(title, words):
    esc = lambda s: str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    return ('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex">'
            f'<title>{esc(title)}</title><body style="font:17px/1.5 system-ui,sans-serif;margin:4em auto;max-width:32em;padding:0 1em">'
            f'<h1 style="font-size:1.3em">{esc(title)}</h1><p>{esc(words)}</p></body>')
