#!/usr/bin/env python3
"""Checks a dashboard post's signature (design: ~/kb, "signed board"; the person, thread signed-board). Standard library only, one file, no Hive imports,
so a warden can read it in a sitting and keep its own copy where the agents can't edit it.

What a mark means. The browser holds a non-extractable P-256 key per device and signs the text the person typed, with the thread and the time.
  pinned    the signature is good and root's key file names this key. A plain append to the board or `hive post --as person` can't make this.
  unpinned  the signature is good but root hasn't pinned the key. Any agent can make its own key, so this is no evidence of who wrote it.
  revoked   root's file names the key and has withdrawn it.
  bad       the signature is wrong, or it doesn't fit the post it's on (other thread, other time, a used nonce, words added in front).
  none      unsigned. That is every old post, every Slack post and every phone post: a claim, neither good nor bad.
It is still evidence, not a word: the agents' user serves the dashboard, so an agent that patches the page's code can have the person's own key sign what it likes.

Version 2 is the desktop app's (projects/word-shell/SIGNED-FROM-START.md): the app's own bar signs, outside the page, and the signed bytes
also name the Hive (an id root made at install, in root's per-Hive pin file), so a post can't be carried to another Hive. Its n counts
the words in UTF-8 bytes. A v2 post on a Hive with no id from root can't be pinned: "unpinned", whatever key signed it.
"""
import base64, hashlib, json, os, re, stat, sys
from datetime import datetime, timezone
from pathlib import Path

PINS = Path("/var/lib/h2warden/person-keys.json")   # root's, world-readable. Format: {"keys": {"<fingerprint>": {"device": "<name>", "revoked": false}}}
WORDLOG = Path("/var/lib/h2word/posts.jsonl")   # the root-run word shell's record (design: projects/word-shell/DESIGN.md). One JSON per line: {"id", "sha256" (hex of the exact utf-8 text), "at", "device" (pinned key fingerprint), "yes"}; only id, sha256 and a non-empty device are read: a line with no pinned device gets no mark. Missing until that service exists.
HIVE_WORD = Path("/var/lib/hive-word")   # root's, one folder per Hive user (dist/install.sh): <user>/pins.json {"hive": "<32 hex>", "keys": {"<fingerprint>": {"key", "device", "revoked"}}}
WINDOW = 300     # seconds between the time signed and the time on the post
TAG = "hive-post-v1"
TAG2 = "hive-post-v2"
# What person_post may put before the signed words, in the order it adds them. Nothing else may be in front of them.
ADDED = re.compile(r"(?:@[A-Za-z0-9_-]+ )?(?:reply to message [0-9a-f]{6,20}: )?(?:\((?:from [^()\n]{1,100}, )?web app(?:, [^\n]*)?\) )?")

P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff
A = P - 3
B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b
N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551
G = (0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296, 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5)

def add(a, b):
    if a is None: return b
    if b is None: return a
    if a[0] == b[0]:
        if (a[1] + b[1]) % P == 0: return None
        m = (3 * a[0] * a[0] + A) * pow(2 * a[1], -1, P) % P
    else:
        m = (b[1] - a[1]) * pow(b[0] - a[0], -1, P) % P
    x = (m * m - a[0] - b[0]) % P
    return (x, (m * (a[0] - x) - a[1]) % P)

def mul(k, pt=G):
    out = None
    while k:
        if k & 1: out = add(out, pt)
        pt = add(pt, pt); k >>= 1
    return out

def unb64(s):
    if not isinstance(s, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", s): raise ValueError("not base64url")
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))

def fingerprint(key):
    """What the person reads off Settings and root pins: 80 bits of the SHA-256 of the raw public key."""
    return hashlib.sha256(unb64(key)).hexdigest()[:20]

def verify(key, msg, sig):
    """ECDSA P-256 with SHA-256. key: 65 raw bytes, sig: r||s, 64 bytes, as WebCrypto gives them."""
    if len(key) != 65 or key[0] != 4 or len(sig) != 64: return False
    q = (int.from_bytes(key[1:33], "big"), int.from_bytes(key[33:], "big"))
    if not (q[0] < P and q[1] < P) or (q[1] * q[1] - q[0] ** 3 - A * q[0] - B) % P: return False
    r, s = int.from_bytes(sig[:32], "big"), int.from_bytes(sig[32:], "big")
    if not (0 < r < N and 0 < s < N): return False
    e = int.from_bytes(hashlib.sha256(msg).digest(), "big")
    w = pow(s, -1, N)
    pt = add(mul(e * w % N), mul(r * w % N, q))
    return pt is not None and pt[0] % N == r

def message(sig, words):
    """The exact bytes the browser signs (web/js/core/sign.js). Newlines can't be in the first five fields: the times and names are checked, the words come last."""
    return "\n".join([TAG, sig["at"], sig["nonce"], sig["thread"], sig["reply_to"], words]).encode()

def message2(sig, words):
    """The bytes the desktop app signs (projects/hive-app/lib.js signedBytes): v1's with the Hive's id after the nonce."""
    return "\n".join([TAG2, sig["at"], sig["nonce"], sig["hive"], sig["thread"], sig["reply_to"], words]).encode()

def hive_file():
    try: import pwd; user = pwd.getpwuid(os.getuid()).pw_name
    except (ImportError, KeyError): return None
    return HIVE_WORD / user / "pins.json"

def hive_pins(path=None, need_root=True):
    """(this Hive's id, its keys) from root's per-Hive pin file, or ("", {}) if it's missing or anyone but root could have changed it."""
    path = path or hive_file()
    try:
        st, dt = path.stat(), path.parent.stat()
        if need_root and any(x.st_uid != 0 or x.st_mode & (stat.S_IWGRP | stat.S_IWOTH) for x in (st, dt)): return "", {}
        j = json.loads(path.read_text())
    except (OSError, ValueError, AttributeError, TypeError): return "", {}
    if not isinstance(j, dict): return "", {}
    hive = j.get("hive") if isinstance(j.get("hive"), str) and re.fullmatch(r"[a-f0-9]{32}", j["hive"]) else ""
    keys = j.get("keys") if isinstance(j.get("keys"), dict) else {}
    return hive, {k: v for k, v in keys.items() if isinstance(v, dict)}

def pins(path=PINS, need_root=True):
    """Root's key file, or {} if it's missing or anyone but root could have written it."""
    try:
        st = path.stat()
        if need_root and (st.st_uid != 0 or st.st_mode & (stat.S_IWGRP | stat.S_IWOTH)): return {}
        keys = json.loads(path.read_text()).get("keys")
    except (OSError, ValueError, AttributeError): return {}
    return keys if isinstance(keys, dict) else {}

def wordlog(path=WORDLOG, need_root=True):
    """{post id: {text hashes}} from the word shell's log, or {} if it's missing, not owned by root, or writable by anyone but root."""
    try:
        st = path.stat()
        if need_root and (st.st_uid != 0 or st.st_mode & (stat.S_IWGRP | stat.S_IWOTH)): return {}
        lines = path.read_text().splitlines()
    except OSError: return {}
    out = {}
    for l in lines:
        try: e = json.loads(l)
        except ValueError: continue
        if isinstance(e, dict) and isinstance(e.get("id"), str) and isinstance(e.get("sha256"), str) and e.get("device"): out.setdefault(e["id"], set()).add(e["sha256"])
    return out

def shell_posted(p, log=None):
    """True only if the word shell's log has this person post's id with the hash of its exact text."""
    if p.get("from") != "person": return False
    log = wordlog() if log is None else log
    return hashlib.sha256(str(p.get("text", "")).encode()).hexdigest() in log.get(p.get("id"), ())

def drafted(p, path=WORDLOG, need_root=True):
    """True if root's log marks this post's id drafted: some of its text came from the dash, which agents can write, so the person sent it but it is
    never their word (a Yes, a No), whatever it says. shell_posted stays True for it. Ask this wherever a post is read as an answer."""
    try:
        st = path.stat()
        if need_root and (st.st_uid != 0 or st.st_mode & (stat.S_IWGRP | stat.S_IWOTH)): return False   # shell_posted trusts nothing in it either
        lines = path.read_text().splitlines()
    except OSError: return False
    for l in lines:
        try: e = json.loads(l)
        except ValueError: continue
        if isinstance(e, dict) and e.get("drafted") and e.get("id") == p.get("id"): return True
    return False

def when(s):
    t = datetime.fromisoformat(s.replace("Z", "+00:00"))
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)

def first_nonces(posts):
    """nonce -> id of the first post on the board carrying it: a copy later on the board is a replay."""
    out = {}
    for p in posts:
        s = p.get("sig")
        if isinstance(s, dict) and isinstance(s.get("nonce"), str): out.setdefault(s["nonce"], p.get("id"))
    return out

def split2(text, n):
    """(added, words) with words the last n UTF-8 bytes of the text, or None if that cuts a character."""
    b = text.encode("utf-8", "surrogatepass")
    if not 0 < n <= len(b): return None
    try: return b[:-n].decode("utf-8"), b[-n:].decode("utf-8")
    except UnicodeDecodeError: return None

def this_account(home=None):
    """True in a --this-account install (dist/get.sh writes .hive-account in the Hive's folder): the Hive runs as its owner, so nothing
    the agents can't also do stands between them and a signature, and no mark can mean the owner wrote it (SIGNED-FROM-START.md)."""
    return Path(home or os.environ.get("HIVE_HOME") or Path.home(), ".hive-account").exists()

def check(p, first=None, pinned=None, hive=None):
    """{"state", "why", "fp", "device", "words", "added"} for a post. first: first_nonces(board), pinned: pins() (for v2, with
    hive_pins()'s keys), hive: this Hive's id (hive_pins()'s, for v2)."""
    s = p.get("sig")
    if not s: return {"state": "none"}
    bad = lambda why, **more: {"state": "bad", "why": why, **more}
    v = s.get("v") if isinstance(s, dict) else None
    fields = ("key", "at", "nonce", "thread", "reply_to", "s") + (("hive",) if v == 2 else ())
    if v not in (1, 2) or not all(isinstance(s.get(k), str) for k in fields) or type(s.get("n")) is not int:
        return bad("the signature isn't in the expected form")
    if any("\n" in s[k] for k in fields if k not in ("key", "s")): return bad("the signature isn't in the expected form")
    text = str(p.get("text", ""))
    if v == 1:
        if not 0 < s["n"] <= len(text): return bad("the signed length doesn't fit the text")
        added, words = text[:-s["n"]], text[-s["n"]:]
    elif (cut := split2(text, s["n"])): added, words = cut
    else: return bad("the signed length doesn't fit the text")
    try: fp = fingerprint(s["key"]); good = verify(unb64(s["key"]), (message if v == 1 else message2)(s, words), unb64(s["s"]))
    except (ValueError, TypeError, OverflowError): return bad("the signature can't be read")
    if not good: return bad("the signature doesn't match the words", fp=fp)
    more = {"fp": fp, "words": words, "added": added}
    if not ADDED.fullmatch(added): return bad("words were added in front of what was signed", **more)
    if s["thread"] != p.get("thread") and not (s["thread"] == "" and p.get("thread") == p.get("id")): return bad(f"signed for thread {s['thread'] or '(a new one)'}", **more)
    if s["reply_to"] and p.get("reply_to") and s["reply_to"] != p["reply_to"]: return bad(f"signed as a reply to {s['reply_to']}", **more)
    if not s["reply_to"] and p.get("reply_to"): return bad("signed as no reply", **more)
    try: gap = abs((when(s["at"]) - when(str(p.get("at", "")))).total_seconds())
    except ValueError: return bad("the signed time can't be read", **more)
    if gap > WINDOW: return bad(f"signed {int(gap)} s from the post's time", **more)
    if first is not None and first.get(s["nonce"], p.get("id")) != p.get("id"): return bad(f"a copy: this signature was first used on {first[s['nonce']]}", **more)
    if v == 2:
        if hive is None or pinned is None:
            hid, hkeys = hive_pins()
            hive = hid if hive is None else hive
            if pinned is None: pinned = {**pins(), **hkeys}
        if not hive: return {"state": "unprovable" if this_account() else "unpinned", **more}   # nothing from root says which Hive this is, so nothing rules out a copy from another
        if s["hive"] != hive: return bad("signed for another Hive", **more)
    if this_account(): return {"state": "unprovable", **more}
    pin = (pins() if pinned is None else pinned).get(fp)
    if not isinstance(pin, dict): return {"state": "unpinned", **more}
    if pin.get("revoked"): return {"state": "revoked", "device": pin.get("device"), **more}
    return {"state": "pinned", "device": pin.get("device"), **more}

def line(r, p=None):
    """The mark `hive read` prints under a post, or "" for an unsigned one or one signed with a key root never pinned."""
    st = r["state"]
    if st == "none": return ""
    if st == "bad": return f"✗ BAD SIGNATURE: {r['why']}"
    who = f"key {r['fp']}" + (f", {r['device']}" if r.get("device") else "")
    if st == "unprovable": return "~ signed, but messages can't be proved here: this Hive runs in its owner's own account, so its agents could have made this signature too"
    if st == "revoked": return f"✗ signed with a withdrawn key ({who})"
    if st == "unpinned": return ""   # post keys retired (projects/safety-gates): a key root never pinned shows nothing, so it gets no mark, as if unsigned
    tail = "".join([f"; the dash added in front, unsigned: {r['added'][:60]!r}" if r.get("added") else "", "; its files aren't signed" if p and p.get("files") else ""])
    return f"✓ signed ({who}, pinned by root){tail}; evidence only, not a word, and an agent can edit this check or the page that signs"
